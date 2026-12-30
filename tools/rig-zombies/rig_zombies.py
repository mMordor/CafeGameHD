#!/usr/bin/env python3
"""
Gives the three zombie models that came WITHOUT animation a skeleton, skin weights and two animations
("Walk" and "Attack"), and writes them as ready-to-use .glb files for the game.

    pip install numpy            (matplotlib is only needed for --preview)
    python rig_zombies.py        (from this folder; reads ./originals, writes ../../public/models/zombie-arena/zombies)
    python rig_zombies.py --preview   also writes PNG pictures of the posed models into ./preview
    python rig_zombies.py --verify    re-reads every written file and checks it independently of the generator

How it works (an "auto-rig"):
  1. The model is baked to its static bind pose (the halloween model already had a skeleton; its pose is baked in and
     the 372 control bones are replaced by 11, which is also much cheaper to animate on a phone).
  2. An 11-bone skeleton is placed using the joint positions in SPECS (read off the model's silhouette).
  3. Every vertex is weighted to its nearest bones (inverse distance, left/right limbs kept apart).
  4. The Walk and Attack clips are generated procedurally (see pose()).
If a model's limbs end up in the wrong place, adjust its entry in SPECS and run the script again.
"""
import json, os, struct, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "originals")
OUT = os.path.abspath(os.path.join(HERE, "..", "..", "public", "models", "zombie-arena", "zombies"))

# Per model: source file, output file, unit (1 source unit in metres), cx (sideways centring), how much the
# generic lean/head animation is applied (the "mad" model is already hunched forward), and joint positions in
# normalised units (height = 1, feet at y = 0, body centred on x = 0; "L" is the +x side).
MODELS = {
    "halloween": dict(src="halloween-zombie.src.glb", out="halloween-zombie.glb", unit=1.0, lean=1.0, head=1.0,
        spec=dict(cx=0.0, hips=(0, .50), chest=(0, .68), neck=(0, .80), top=(0, 1.0),
                  shoulder=(.10, .77), elbow=(.28, .64), hand=(.47, .52), hip=(.06, .50), knee=(.07, .27), ankle=(.07, .06))),
    "troll": dict(src="troll.src.glb", out="troll.glb", unit=1.0, lean=1.0, head=1.0,
        spec=dict(cx=0.0, hips=(0, .42), chest=(0, .62), neck=(0, .80), top=(0, 1.0),
                  shoulder=(.20, .74), elbow=(.38, .50), hand=(.58, .27), hip=(.08, .41), knee=(.08, .22), ankle=(.09, .04))),
    "mad": dict(src="mad-zombie.src.glb", out="mad-zombie.glb", unit=0.01, lean=0.25, head=0.5,
        spec=dict(cx=-0.08, hips=(0, .45), chest=(0, .65), neck=(0, .80), top=(0, 1.0),
                  shoulder=(.12, .72), elbow=(.25, .66), hand=(.37, .60), hip=(.115, .45), knee=(.115, .25), ankle=(.115, .05),
                  # this model's right (−x) arm hangs straight down instead of mirroring the left one
                  shoulderR=(-.12, .72), elbowR=(-.18, .56), handR=(-.19, .42))),
}

BONES = ["Hips", "Spine", "Head", "ArmL", "ForeL", "ArmR", "ForeR", "ThighL", "ShinL", "ThighR", "ShinR"]
PARENT = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 0, 9]
CLIP_LENGTH = {"Walk": 1.2, "Attack": 0.9}

# ------------------------------------------------------------------------------------------------ glTF reading
CT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}

def load_glb(path):
    b = open(path, "rb").read(); off = 12; js = bn = None
    while off < len(b):
        cl, ct = struct.unpack("<II", b[off:off + 8]); data = b[off + 8:off + 8 + cl]
        if ct == 0x4E4F534A: js = json.loads(data)
        elif ct == 0x004E4942: bn = data
        off += 8 + cl
    return js, bn

def read_acc(js, bn, i):
    a = js["accessors"][i]; bv = js["bufferViews"][a["bufferView"]]
    n = NC[a["type"]]; dt = np.dtype(CT[a["componentType"]]); o = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = bv.get("byteStride")
    if stride and stride != dt.itemsize * n:
        raw = np.frombuffer(bn, dtype=np.uint8, count=a["count"] * stride, offset=o).reshape(a["count"], stride)[:, :dt.itemsize * n].copy()
        arr = raw.view(dt).reshape(a["count"], n)
    else:
        arr = np.frombuffer(bn, dtype=dt, count=a["count"] * n, offset=o).reshape(a["count"], n)
    if a.get("normalized"): arr = arr.astype(np.float32) / np.iinfo(dt).max
    return arr

def local_matrix(n):
    if "matrix" in n: return np.array(n["matrix"], dtype=np.float64).reshape(4, 4).T
    T = np.eye(4); T[:3, 3] = n.get("translation", [0, 0, 0])
    x, y, z, w = n.get("rotation", [0, 0, 0, 1])
    R = np.eye(4); R[:3, :3] = [[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]]
    return T @ R @ np.diag(list(n.get("scale", [1, 1, 1])) + [1])

def world_matrices(js):
    nodes = js["nodes"]; parent = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []): parent[c] = i
    W = [None] * len(nodes)
    def get(i):
        if W[i] is None: W[i] = (get(parent[i]) if i in parent else np.eye(4)) @ local_matrix(nodes[i])
        return W[i]
    for i in range(len(nodes)): get(i)
    return W

def bake(path):
    """The model's primitives as static, Y-up geometry in its bind pose."""
    js, bn = load_glb(path); W = world_matrices(js); prims = []
    for i, n in enumerate(js["nodes"]):
        if "mesh" not in n: continue
        for pr in js["meshes"][n["mesh"]]["primitives"]:
            at = pr["attributes"]; pos = read_acc(js, bn, at["POSITION"]).astype(np.float64)
            nor = read_acc(js, bn, at["NORMAL"]).astype(np.float64) if "NORMAL" in at else None
            ph = np.hstack([pos, np.ones((len(pos), 1))])
            if "skin" in n and "JOINTS_0" in at:
                sk = js["skins"][n["skin"]]
                ibm = read_acc(js, bn, sk["inverseBindMatrices"]).reshape(-1, 4, 4).astype(np.float64).transpose(0, 2, 1)
                J = read_acc(js, bn, at["JOINTS_0"]).astype(int); Wt = read_acc(js, bn, at["WEIGHTS_0"]).astype(np.float64)
                jm = np.array([W[j] @ ibm[k] for k, j in enumerate(sk["joints"])])
                P = np.zeros((len(pos), 3)); N = np.zeros((len(pos), 3))
                for c in range(4):
                    M = jm[J[:, c]]
                    P += Wt[:, c:c+1] * np.einsum("vij,vj->vi", M, ph)[:, :3]
                    if nor is not None: N += Wt[:, c:c+1] * np.einsum("vij,vj->vi", M[:, :3, :3], nor)
            else:
                M = W[i]; P = (M @ ph.T).T[:, :3]; N = (M[:3, :3] @ nor.T).T if nor is not None else None
            if N is not None: N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
            idx = read_acc(js, bn, pr["indices"]).ravel() if "indices" in pr else np.arange(len(P))
            extra = {k: read_acc(js, bn, at[k]) for k in at if k.startswith("TEXCOORD") or k.startswith("COLOR")}
            prims.append(dict(pos=P, nor=N, idx=idx, extra=extra, material=pr.get("material"), mode=pr.get("mode", 4)))
    return js, bn, prims

def normalise(prims):
    """Height 1, feet on y = 0, centred in x and z. Returns the original height (source units)."""
    P = np.vstack([q["pos"] for q in prims]); mn, mx = P.min(0), P.max(0); H = mx[1] - mn[1]
    off = np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
    for q in prims: q["pos"] = (q["pos"] - off) / H
    return H

# ------------------------------------------------------------------------------------------------ quaternions (x y z w)
def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz])
def qinv(q): return np.array([-q[0], -q[1], -q[2], q[3]]) / np.dot(q, q)
def qaxis(axis, deg):
    a = np.radians(deg) / 2; ax = np.array(axis, float); ax /= np.linalg.norm(ax)
    return np.array([*(ax * np.sin(a)), np.cos(a)])
def qrot(q, v): return qmul(qmul(q, np.array([*v, 0.0])), qinv(q))[:3]
def qfromto(a, b):
    a = np.asarray(a, float) / np.linalg.norm(a); b = np.asarray(b, float) / np.linalg.norm(b); d = float(np.dot(a, b))
    if d > 0.999999: return np.array([0, 0, 0, 1.0])
    if d < -0.999999:
        ax = np.cross(a, [1, 0, 0])
        if np.linalg.norm(ax) < 1e-6: ax = np.cross(a, [0, 1, 0])
        return qaxis(ax, 180)
    q = np.array([*np.cross(a, b), 1 + d]); return q / np.linalg.norm(q)
def qmat(q):
    x, y, z, w = q
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
def qcanon(q, prev):  # same hemisphere as the previous key, so interpolation takes the short way round
    return -q if prev is not None and np.dot(q, prev) < 0 else q

# ------------------------------------------------------------------------------------------------ rig
def joint_positions(spec, P):
    def p3(xy, r=0.07):
        d = np.hypot(P[:, 0] - xy[0], P[:, 1] - xy[1]); m = d < r
        return np.array([xy[0], xy[1], np.median(P[m, 2]) if m.sum() > 3 else 0.0])
    sh, el, ha = spec["shoulder"], spec["elbow"], spec["hand"]
    shR = spec.get("shoulderR", (-sh[0], sh[1])); elR = spec.get("elbowR", (-el[0], el[1])); haR = spec.get("handR", (-ha[0], ha[1]))
    hp, kn, an = spec["hip"], spec["knee"], spec["ankle"]
    return dict(hips=p3(spec["hips"]), chest=p3(spec["chest"]), neck=p3(spec["neck"]), top=p3(spec["top"]),
                shL=p3(sh), elL=p3(el), haL=p3(ha), shR=p3(shR), elR=p3(elR), haR=p3(haR),
                hpL=p3(hp), knL=p3(kn), anL=p3(an), hpR=p3((-hp[0], hp[1])), knR=p3((-kn[0], kn[1])), anR=p3((-an[0], an[1])))

def bone_segments(J):
    mid = (J["hips"] + J["chest"]) / 2
    return [(J["hips"], mid), (mid, J["neck"]), (J["neck"], J["top"]), (J["shL"], J["elL"]), (J["elL"], J["haL"]),
            (J["shR"], J["elR"]), (J["elR"], J["haR"]), (J["hpL"], J["knL"]), (J["knL"], J["anL"]), (J["hpR"], J["knR"]), (J["knR"], J["anR"])]

def seg_dist(P, a, b):
    ab = b - a; t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)

SIDE = {3: +1, 4: +1, 7: +1, 8: +1, 5: -1, 6: -1, 9: -1, 10: -1}  # bone -> side of the body
def skin_weights(P, J, power=4.0, eps=0.015):
    D = np.stack([seg_dist(P, a, b) for a, b in bone_segments(J)], axis=1)
    D[:, 0] *= 0.85; D[:, 1] *= 0.85                               # torso bones win ties against the limbs
    W = 1.0 / (D + eps) ** power
    for k, sd in SIDE.items(): W[(P[:, 0] - J["hips"][0]) * sd < -0.045, k] = 0   # no cross-body influence
    idx = np.argsort(-W, axis=1)[:, :4]
    top = np.take_along_axis(W, idx, axis=1); top /= top.sum(axis=1, keepdims=True)
    return idx.astype(np.uint16), top.astype(np.float32)

def bind_positions(J):
    return [np.array(J[k]) for k in ("hips", "chest", "neck", "shL", "elL", "shR", "elR", "hpL", "knL", "hpR", "knR")]

def local_bind(J):
    w = bind_positions(J); return [w[i] - (w[PARENT[i]] if PARENT[i] >= 0 else 0) for i in range(len(w))]

# ------------------------------------------------------------------------------------------------ clips
def pose(clip, t, J, lean=1.0, head=1.0):
    """Local rotation of every bone (xyzw) and the Hips translation change at time t. Axes: +x = left, +y = up, +z = forward."""
    R = [np.array([0, 0, 0, 1.0]) for _ in BONES]; dpos = np.zeros(3); sway = 0.0; l = 0.0
    if clip == "Walk":
        ph = 2 * np.pi * t / CLIP_LENGTH["Walk"]; s, c = np.sin(ph), np.cos(ph)
        R[7] = qaxis([1, 0, 0], -24 * s); R[9] = qaxis([1, 0, 0], 24 * s)                    # thighs swing (negative = forward)
        R[8] = qaxis([1, 0, 0], 38 * max(0, c)); R[10] = qaxis([1, 0, 0], 38 * max(0, -c))   # knees fold as the leg swings forward
        dpos = np.array([0.008 * s, 0.012 * np.cos(2 * ph), 0.0])
        R[0] = qmul(qaxis([0, 0, 1], 2.5 * s), qaxis([0, 1, 0], -3 * s))
        R[1] = qmul(qaxis([1, 0, 0], 11 * lean), qmul(qaxis([0, 0, 1], 3 * s), qaxis([0, 1, 0], 4 * s)))
        R[2] = qmul(qaxis([1, 0, 0], 14 * head), qaxis([0, 0, 1], 7 * np.sin(ph + 1.0)))
        sway = 7 * s
    else:  # Attack: a lunge forward with the head snapping down
        l = np.sin(np.pi * t / CLIP_LENGTH["Attack"]) ** 2
        R[7] = qaxis([1, 0, 0], -10); R[9] = qaxis([1, 0, 0], -6); R[8] = qaxis([1, 0, 0], 16); R[10] = qaxis([1, 0, 0], 12)
        dpos = np.array([0.0, -0.02 * l, 0.045 * l])
        R[0] = qaxis([1, 0, 0], 6 * l)
        R[1] = qaxis([1, 0, 0], (8 + 16 * l) * lean)
        R[2] = qaxis([1, 0, 0], (12 + 26 * l) * head)
    for arm, fore, sd, sh, el, ha in ((3, 4, +1, "shL", "elL", "haL"), (5, 6, -1, "shR", "elR", "haR")):
        up = J[el] - J[sh]; fo = J[ha] - J[el]
        drop = lambda deg: np.array([0.0, -np.sin(np.radians(deg)), np.cos(np.radians(deg))])   # forward, slightly down
        qa = qfromto(up, drop(14 if clip == "Walk" else 6))
        qa = qmul(qaxis([1, 0, 0], -12 * l), qa) if clip == "Attack" else qmul(qaxis([1, 0, 0], -sway * sd * 0.6), qa)
        qa = qmul(qaxis([0, 1, 0], -sd * 6), qa)                                                 # a little spread
        R[arm] = qa
        d = qfromto(qrot(qa, fo / np.linalg.norm(fo)), drop(26 if clip == "Walk" else 14))
        R[fore] = qmul(qinv(qa), qmul(d, qa))
    return R, dpos

def sample_clip(clip, J, lean, head, n=17):
    T = CLIP_LENGTH[clip]; times = np.linspace(0, T, n); rots = [[] for _ in BONES]; trans = []; prev = [None] * len(BONES); lb = local_bind(J)
    for t in times:
        R, dpos = pose(clip, t if t < T - 1e-9 else 0.0, J, lean, head)         # last key == first key: seamless loop
        for i, q in enumerate(R): q = qcanon(q, prev[i]); prev[i] = q; rots[i].append(q)
        trans.append(lb[0] + dpos)
    return times, [np.array(r) for r in rots], np.array(trans)

def skin_pose(P, idx, wts, J, R, dpos):
    """Linear-blend skinning in numpy (used for the preview pictures and to check the exported files)."""
    wb = bind_positions(J); lb = local_bind(J); world = [None] * len(BONES); wrot = [None] * len(BONES)
    for i in range(len(BONES)):
        t = lb[i] + (dpos if i == 0 else 0)
        if PARENT[i] < 0: wrot[i] = R[i]; world[i] = t
        else: pr = wrot[PARENT[i]]; wrot[i] = qmul(pr, R[i]); world[i] = world[PARENT[i]] + qrot(pr, t)
    out = np.zeros_like(P)
    for c in range(4):
        for k in np.unique(idx[:, c]):
            m = idx[:, c] == k; out[m] += wts[m, c, None] * ((P[m] - wb[k]) @ qmat(wrot[k]).T + world[k])
    return out

# ------------------------------------------------------------------------------------------------ glTF writing
class Writer:
    def __init__(self): self.bin = bytearray(); self.views = []; self.accessors = []
    def view(self, data, target=None):
        while len(self.bin) % 4: self.bin.append(0)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target: v["target"] = target
        self.bin += data; self.views.append(v); return len(self.views) - 1
    def accessor(self, arr, ctype, typ, target=None, minmax=False):
        dt = {5126: "<f4", 5123: "<u2", 5125: "<u4"}[ctype]; a = np.ascontiguousarray(arr, dtype=dt)
        acc = {"bufferView": self.view(a.tobytes(), target), "componentType": ctype, "count": int(a.shape[0]), "type": typ}
        if minmax: acc["min"] = a.min(axis=0).astype(float).tolist() if a.ndim > 1 else [float(a.min())]; acc["max"] = a.max(axis=0).astype(float).tolist() if a.ndim > 1 else [float(a.max())]
        self.accessors.append(acc); return len(self.accessors) - 1

def write_glb(path, gltf, binary):
    js = json.dumps(gltf, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4); binary = bytes(binary) + b"\0" * (-len(binary) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total)); f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack("<II", len(binary), 0x004E4942)); f.write(binary)

def build(name, cfg):
    js, bn, prims = bake(os.path.join(SRC, cfg["src"])); H = normalise(prims); spec = cfg["spec"]
    S = H * cfg["unit"]                                       # metres per normalised unit
    for q in prims: q["pos"][:, 0] -= spec["cx"]
    P = np.vstack([q["pos"] for q in prims]); J = joint_positions(spec, P); idx, wts = skin_weights(P, J)
    w = Writer(); out = {"asset": {"version": "2.0", "generator": "Zombie Arena rig_zombies.py (auto-rig of the original model)"}}

    # skeleton: bone nodes then the mesh node(s)
    lb = local_bind(J); nodes = []
    for i, b in enumerate(BONES):
        nodes.append({"name": b, "translation": (lb[i] * S).tolist(), "children": [j for j in range(len(BONES)) if PARENT[j] == i]})
    for n in nodes:
        if not n["children"]: del n["children"]
    wb = bind_positions(J)
    ibm = np.zeros((len(BONES), 16), dtype=np.float32)
    for i, p in enumerate(wb): ibm[i] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, *(-(p * S)), 1]    # translate(-bind position), column-major
    out["skins"] = [{"joints": list(range(len(BONES))), "inverseBindMatrices": w.accessor(ibm, 5126, "MAT4"), "skeleton": 0, "name": "ZombieRig"}]

    primitives = []; start = 0
    for q in prims:
        n = len(q["pos"]); sl = slice(start, start + n); start += n
        at = {"POSITION": w.accessor(q["pos"] * S, 5126, "VEC3", 34962, True)}
        if q["nor"] is not None: at["NORMAL"] = w.accessor(q["nor"], 5126, "VEC3", 34962)
        for k, arr in q["extra"].items(): at[k] = w.accessor(arr, 5126, "VEC2" if arr.shape[1] == 2 else "VEC4", 34962)
        at["JOINTS_0"] = w.accessor(idx[sl], 5123, "VEC4", 34962); at["WEIGHTS_0"] = w.accessor(wts[sl], 5126, "VEC4", 34962)
        ind = q["idx"]; pr = {"attributes": at, "indices": w.accessor(ind, 5125 if ind.max() > 65535 else 5123, "SCALAR", 34963), "mode": q["mode"]}
        if q["material"] is not None: pr["material"] = q["material"]
        primitives.append(pr)
    out["meshes"] = [{"name": name, "primitives": primitives}]
    nodes.append({"name": name + "_mesh", "mesh": 0, "skin": 0}); out["nodes"] = nodes
    out["scenes"] = [{"nodes": [0, len(nodes) - 1]}]; out["scene"] = 0

    # keep the original look: materials, textures, samplers, images (copied byte for byte)
    for k in ("materials", "textures", "samplers", "extensionsUsed"):
        if k in js: out[k] = js[k]
    if "images" in js:
        out["images"] = []
        for im in js["images"]:
            bv = js["bufferViews"][im["bufferView"]]; data = bn[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
            out["images"].append({"bufferView": w.view(data), "mimeType": im["mimeType"], **({"name": im["name"]} if "name" in im else {})})

    out["animations"] = []
    for clip in ("Walk", "Attack"):
        times, rots, trans = sample_clip(clip, J, cfg["lean"], cfg["head"]); tacc = w.accessor(times.astype(np.float32), 5126, "SCALAR", None, True)
        samplers = []; channels = []
        for i in range(len(BONES)):
            samplers.append({"input": tacc, "output": w.accessor(rots[i], 5126, "VEC4"), "interpolation": "LINEAR"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": i, "path": "rotation"}})
        samplers.append({"input": tacc, "output": w.accessor(trans * S, 5126, "VEC3"), "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": 0, "path": "translation"}})
        out["animations"].append({"name": clip, "samplers": samplers, "channels": channels})

    out["accessors"] = w.accessors; out["bufferViews"] = w.views; out["buffers"] = [{"byteLength": (len(w.bin) + 3) // 4 * 4}]
    path = os.path.join(OUT, cfg["out"]); os.makedirs(OUT, exist_ok=True); write_glb(path, out, w.bin)
    print(f"{name}: wrote {path} ({os.path.getsize(path) / 1024:.0f} KB, {len(P)} vertices, {len(BONES)} bones, clips Walk/Attack)")
    return P, J, idx, wts, S

# ------------------------------------------------------------------------------------------------ checks and pictures
def verify(name, cfg, P, J, idx, wts, S):
    """Reads the written file back WITHOUT using the generator's data and compares a posed frame with numpy skinning."""
    js, bn = load_glb(os.path.join(OUT, cfg["out"])); problems = []
    n_j = len(js["skins"][0]["joints"]); pr = js["meshes"][0]["primitives"][0]; at = pr["attributes"]
    pos = read_acc(js, bn, at["POSITION"]).astype(float); J0 = read_acc(js, bn, at["JOINTS_0"]).astype(int); W0 = read_acc(js, bn, at["WEIGHTS_0"]).astype(float)
    if not np.allclose(W0.sum(1), 1, atol=1e-4): problems.append("weights do not sum to 1")
    if J0.max() >= n_j: problems.append("joint index out of range")
    if not np.isfinite(pos).all(): problems.append("non-finite positions")
    if abs(pos[:, 1].min()) > 1e-3: problems.append("feet are not on y = 0")
    # structural rules from the glTF 2.0 specification that loaders and validators enforce
    for i, acc in enumerate(js["accessors"]):
        bv = js["bufferViews"][acc["bufferView"]]; size = np.dtype(CT[acc["componentType"]]).itemsize
        if (bv.get("byteOffset", 0) + acc.get("byteOffset", 0)) % size: problems.append(f"accessor {i} is not aligned to its component size")
        if acc["count"] <= 0: problems.append(f"accessor {i} is empty")
        if bv["byteOffset"] + bv["byteLength"] > js["buffers"][0]["byteLength"]: problems.append(f"bufferView of accessor {i} runs past the buffer")
    if "min" not in js["accessors"][at["POSITION"]] or "max" not in js["accessors"][at["POSITION"]]: problems.append("POSITION has no min/max")
    if read_acc(js, bn, pr["indices"]).max() >= len(pos): problems.append("an index points past the vertices")
    for tex in js.get("textures", []):
        src = tex.get("source", tex.get("extensions", {}).get("EXT_texture_webp", {}).get("source"))
        if src is None or src >= len(js.get("images", [])): problems.append("a texture points at a missing image")
    for im in js.get("images", []):
        if im["bufferView"] >= len(js["bufferViews"]): problems.append("an image points at a missing bufferView")
    for a_ in js["animations"]:
        for smp in a_["samplers"]:
            ts = read_acc(js, bn, smp["input"]).ravel()
            if not (np.diff(ts) > 0).all(): problems.append(f"{a_['name']}: keyframe times are not strictly increasing")
            out = read_acc(js, bn, smp["output"])
            if out.shape[1] == 4 and np.abs(np.linalg.norm(out, axis=1) - 1).max() > 1e-3: problems.append(f"{a_['name']}: a rotation key is not a unit quaternion")
            if len(out) != len(ts): problems.append(f"{a_['name']}: sampler input/output counts differ")
    child_of = {c for n in js["nodes"] for c in n.get("children", [])}
    roots = [i for i in js["scenes"][0]["nodes"]]
    if any(j in roots for j in js["skins"][0]["joints"][1:]): problems.append("a non-root bone is also a scene root")
    if len([i for i in range(len(js["nodes"])) if i not in child_of]) != len(roots): problems.append("scene roots do not match the node tree")
    # bind pose reproduces the mesh
    ibm = read_acc(js, bn, js["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
    Wm = world_matrices(js); jm = [Wm[j] @ ibm[k] for k, j in enumerate(js["skins"][0]["joints"])]
    ph = np.hstack([pos, np.ones((len(pos), 1))]); bind = sum(W0[:, c:c+1] * np.einsum("vij,vj->vi", np.array(jm)[J0[:, c]], ph)[:, :3] for c in range(4))
    if np.abs(bind - pos).max() > 1e-5: problems.append("bind pose does not reproduce the mesh")
    # animated frames, evaluated from the file's own samplers: exactly right ON a keyframe, and within a few
    # millimetres between two keyframes (the file stores 17 keys per loop and the player interpolates linearly)
    for a in js["animations"]:
        times = read_acc(js, bn, a["samplers"][0]["input"]).ravel()
        for t, tol, label in ((times[5], 1e-4, "on a key"), (times[-1] * 0.37, 6e-3, "between keys")):
            nodes = [dict(n) for n in js["nodes"]]
            for ch in a["channels"]:
                s = a["samplers"][ch["sampler"]]; ts = read_acc(js, bn, s["input"]).ravel(); vs = read_acc(js, bn, s["output"]).astype(float)
                k = min(np.searchsorted(ts, t, side="right") - 1, len(ts) - 2); f = (t - ts[k]) / (ts[k+1] - ts[k]); node = nodes[ch["target"]["node"]]
                if ch["target"]["path"] == "translation": node["translation"] = (vs[k] * (1 - f) + vs[k+1] * f).tolist()
                else:
                    q0, q1 = vs[k], vs[k+1]; q1 = -q1 if np.dot(q0, q1) < 0 else q1; q = q0 * (1 - f) + q1 * f; node["rotation"] = (q / np.linalg.norm(q)).tolist()
            js2 = dict(js); js2["nodes"] = nodes; W2 = world_matrices(js2); jm2 = [W2[j] @ ibm[k] for k, j in enumerate(js["skins"][0]["joints"])]
            posed = sum(W0[:, c:c+1] * np.einsum("vij,vj->vi", np.array(jm2)[J0[:, c]], ph)[:, :3] for c in range(4))
            R, dp = pose(a["name"], t, J, cfg["lean"], cfg["head"]); ref = skin_pose(P, idx, wts, J, R, dp) * S
            err = np.abs(posed - ref).max()
            if err > tol: problems.append(f"{a['name']} {label}: file animation differs from the reference by {err:.5f} m (allowed {tol})")
        if np.abs(posed - pos).max() < 0.05: problems.append(f"{a['name']}: the model barely moves")
    print(f"{name}: verification " + ("OK" if not problems else "FAILED: " + "; ".join(problems)))
    return not problems

def preview(name, cfg, P, J, idx, wts):
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    os.makedirs(os.path.join(HERE, "preview"), exist_ok=True)
    cases = [("Bind", 0), ("Walk", 0.0), ("Walk", 0.3), ("Walk", 0.6), ("Walk", 0.9), ("Attack", 0.31)]
    fig, axes = plt.subplots(2, 6, figsize=(21, 8))
    for c, (clip, t) in enumerate(cases):
        R, dp = ([np.array([0, 0, 0, 1.0])] * len(BONES), np.zeros(3)) if clip == "Bind" else pose(clip, t, J, cfg["lean"], cfg["head"])
        Q = skin_pose(P, idx, wts, J, R, dp)
        for r, (a, b) in enumerate([(0, 1), (2, 1)]):
            ax = axes[r][c]; ax.scatter(Q[:, a], Q[:, b], s=0.3, c="k"); ax.set_aspect("equal"); ax.set_title(f"{clip} {t}")
    plt.tight_layout(); plt.savefig(os.path.join(HERE, "preview", f"{name}.png"), dpi=48)

if __name__ == "__main__":
    ok = True
    for name, cfg in MODELS.items():
        P, J, idx, wts, S = build(name, cfg)
        if "--verify" in sys.argv: ok = verify(name, cfg, P, J, idx, wts, S) and ok
        if "--preview" in sys.argv: preview(name, cfg, P, J, idx, wts)
    sys.exit(0 if ok else 1)

// The arena's obstacles and the movement/collision maths. Pure functions, no three.js and no React,
// so the same code serves the camera now and zombies/bullets later, and node --test can check it.
import { ARENA } from "./GameConfig";

export type Obstacle =
  | { id: string; kind: "box"; x: number; z: number; rotY: number; w: number; d: number; h: number }
  | { id: string; kind: "cylinder"; x: number; z: number; radius: number; h: number };

const rad = (deg: number) => (deg * Math.PI) / 180;
const polar = (r: number, angleDeg: number) => ({ x: r * Math.cos(rad(angleDeg)), z: r * Math.sin(rad(angleDeg)) });
// Box rotation that makes its long side (local x) run along the circle at the given angle.
const tangentRot = (angleDeg: number) => -rad(angleDeg + 90);

function crate(id: string, r: number, angle: number, rotDeg: number): Obstacle {
  return { id, kind: "box", ...polar(r, angle), rotY: rad(rotDeg), w: 2.2, d: 2.2, h: 1.4 };
}
function lowWall(id: string, r: number, angle: number): Obstacle {
  return { id, kind: "box", ...polar(r, angle), rotY: tangentRot(angle), w: 6, d: 0.8, h: 1.8 };
}
function pillar(id: string, r: number, angle: number): Obstacle {
  return { id, kind: "cylinder", ...polar(r, angle), radius: 1, h: ARENA.wallHeight };
}
function barrel(id: string, r: number, angle: number): Obstacle {
  return { id, kind: "cylinder", ...polar(r, angle), radius: 0.6, h: 1.1 };
}

// Hand-placed so every part of the arena offers cover without ever sealing off a lane:
// an open centre, a ring of crates, curved low walls, barrels near the centre and tall pillars outside.
export const OBSTACLES: readonly Obstacle[] = [
  crate("crate-1", 11, 20, 20),
  crate("crate-2", 11, 110, 65),
  crate("crate-3", 11, 200, 10),
  crate("crate-4", 11, 290, 80),
  lowWall("wall-1", 17, 65),
  lowWall("wall-2", 17, 155),
  lowWall("wall-3", 17, 245),
  lowWall("wall-4", 17, 335),
  barrel("barrel-1", 7, 45),
  barrel("barrel-2", 7, 135),
  barrel("barrel-3", 7, 225),
  barrel("barrel-4", 7, 315),
  pillar("pillar-1", 23, 0),
  pillar("pillar-2", 23, 90),
  pillar("pillar-3", 23, 180),
  pillar("pillar-4", 23, 270),
];

// Smallest circle around the obstacle's footprint (used by layout checks and later by spawning).
export function boundingRadius(o: Obstacle): number {
  return o.kind === "cylinder" ? o.radius : Math.hypot(o.w / 2, o.d / 2);
}

export type Vec2 = { x: number; z: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// Pushes a circle (the player's body) out of one obstacle. Returns the corrected position.
function pushOut(p: Vec2, radius: number, o: Obstacle): Vec2 {
  if (o.kind === "cylinder") {
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    const dist = Math.hypot(dx, dz);
    const min = o.radius + radius;
    if (dist >= min) return p;
    if (dist < 1e-6) return { x: o.x + min, z: o.z }; // exactly on the centre: any direction will do
    const k = min / dist;
    return { x: o.x + dx * k, z: o.z + dz * k };
  }

  // Box: work in the box's own axes (local x = (cos r, -sin r), local z = (sin r, cos r) in world x/z).
  const c = Math.cos(o.rotY);
  const s = Math.sin(o.rotY);
  const dx = p.x - o.x;
  const dz = p.z - o.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const hw = o.w / 2;
  const hd = o.d / 2;

  const cx = clamp(lx, -hw, hw);
  const cz = clamp(lz, -hd, hd);
  const nx = lx - cx;
  const nz = lz - cz;
  const dist = Math.hypot(nx, nz);
  if (dist >= radius) return p;

  let outX: number;
  let outZ: number;
  if (dist > 1e-6) {
    // Outside the box but closer than the body radius: slide along the closest point.
    const k = radius / dist;
    outX = cx + nx * k;
    outZ = cz + nz * k;
  } else {
    // Centre is inside the box: leave through the nearest face.
    const gaps = [hw - lx, lx + hw, hd - lz, lz + hd]; // +x, -x, +z, -z faces
    const i = gaps.indexOf(Math.min(...gaps));
    outX = lx;
    outZ = lz;
    if (i === 0) outX = hw + radius;
    else if (i === 1) outX = -hw - radius;
    else if (i === 2) outZ = hd + radius;
    else outZ = -hd - radius;
  }
  return { x: o.x + outX * c + outZ * s, z: o.z - outX * s + outZ * c };
}

// Keeps a body of `radius` inside the arena wall and outside every obstacle. A few passes settle
// corners where two obstacles (or an obstacle and the wall) push in different directions.
export function resolveMovement(
  pos: Vec2,
  radius: number,
  obstacles: readonly Obstacle[] = OBSTACLES,
  arenaRadius: number = ARENA.radius
): Vec2 {
  let p = { x: pos.x, z: pos.z };
  const limit = arenaRadius - radius;
  for (let pass = 0; pass < 3; pass++) {
    const d = Math.hypot(p.x, p.z);
    if (d > limit) p = { x: (p.x / d) * limit, z: (p.z / d) * limit };
    for (const o of obstacles) p = pushOut(p, radius, o);
  }
  const d = Math.hypot(p.x, p.z);
  if (d > limit) p = { x: (p.x / d) * limit, z: (p.z / d) * limit };
  return p;
}

// True when a body of `radius` can walk the straight line from a to b without touching an obstacle
// (sampled every `step` units). Used by zombies to decide whether to beeline or to go around.
export function isPathClear(a: Vec2, b: Vec2, radius: number, obstacles: readonly Obstacle[] = OBSTACLES, step = 0.4): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / step));
  for (let i = 1; i < n; i++) {
    const p = { x: a.x + (dx * i) / n, z: a.z + (dz * i) / n };
    for (const o of obstacles) if (pushOut(p, radius, o) !== p) return false;
  }
  return true;
}

// Desktop WASD → world-space velocity for a camera that faces `yaw` (0 = looking down −z).
// Diagonals are normalised so moving diagonally is not faster.
export function moveVector(input: { forward: number; right: number }, yaw: number): Vec2 {
  const len = Math.hypot(input.forward, input.right);
  if (len === 0) return { x: 0, z: 0 };
  const f = input.forward / len;
  const r = input.right / len;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  return { x: fx * f + rx * r, z: fz * f + rz * r };
}

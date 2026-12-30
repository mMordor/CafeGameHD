"use client";

import { useEffect, useMemo, useRef } from "react";
import { AnimationMixer, Box3, Group, Vector3 } from "three";
import type { AnimationAction, AnimationClip, Material, Mesh, MeshStandardMaterial } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import type { GameManager } from "../engine/GameManager";
import type { Zombie } from "../engine/ZombieAI";
import { ZOMBIE_MODELS, ZOMBIE_TYPES, ZOMBIE_VISUALS, WAVE_RULES, modelFor } from "../engine/ZombieConfig";
import type { ZombieKind, ZombieModelDef } from "../engine/ZombieConfig";
import { disposeModel } from "./modelUtils";

// The 3D zombie models (Medium and High graphics). The models are loaded once; each zombie on the field is shown by an
// INSTANCE (a clone of a model) taken from a pool: instances are created ahead of time, handed to zombies as they
// spawn, and returned to the pool when the zombie is gone, so nothing is created or destroyed while playing. Instances
// share their geometry and textures with the loaded file; only the skeleton, the animation mixer and the materials
// (needed for the hit flash) are per instance.

const URLS = Object.values(ZOMBIE_MODELS).map((m) => m.url);
const PREWARM = 3; // instances of every model created up front, so the first spawns do not hitch

export function preloadZombieModels(): void {
  useLoader.preload(GLTFLoader, URLS);
}

type Prepared = {
  def: ZombieModelDef;
  gltf: GLTF;
  scale: number; // makes the model as tall as the zombie type's hit box
  center: Vector3; // model-space point that should stand on the ground at the zombie's position
  move?: AnimationClip;
  attack?: AnimationClip;
};

type Instance = {
  prepared: Prepared;
  group: Group; // positioned/rotated by the zombie every frame
  root: Group;
  materials: Material[];
  mixer: AnimationMixer | null;
  moveAction: AnimationAction | null;
  attackAction: AnimationAction | null;
  state: "move" | "attack";
  flash: boolean;
};

// Works out the scale and ground point of a loaded model from its real (skinned, posed) bounding box.
function prepare(def: ZombieModelDef, gltf: GLTF): Prepared {
  const kind = (Object.keys(ZOMBIE_VISUALS) as ZombieKind[]).find((k) => ZOMBIE_VISUALS[k].includes(def.id)) ?? "normal";
  const probe = cloneSkinned(gltf.scene) as Group;
  probe.updateMatrixWorld(true);
  const box = new Box3().setFromObject(probe, true);
  const size = box.getSize(new Vector3());
  const middle = box.getCenter(new Vector3());
  const scale = size.y > 1e-6 ? ZOMBIE_TYPES[kind].height / size.y : 1;
  const byName = (name?: string) => (name ? gltf.animations.find((a) => a.name === name) : undefined);
  return {
    def, gltf, scale,
    center: new Vector3(middle.x, box.min.y, middle.z),
    move: byName(def.clips?.move),
    attack: byName(def.clips?.attack),
  };
}

function createInstance(p: Prepared, castShadow: boolean): Instance {
  const root = cloneSkinned(p.gltf.scene) as Group;
  const materials: Material[] = [];
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false; // skinned bounds are unreliable and the arena is small
    mesh.castShadow = castShadow;
    // own materials: the hit flash changes the emissive colour of one zombie only
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.push(m);
  });
  root.position.set(-p.center.x, -p.center.y, -p.center.z);

  const holder = new Group();
  holder.rotation.y = p.def.yaw;
  holder.scale.setScalar(p.scale);
  holder.add(root);
  const group = new Group();
  group.add(holder);
  group.visible = false;

  let mixer: AnimationMixer | null = null;
  let moveAction: AnimationAction | null = null;
  let attackAction: AnimationAction | null = null;
  if (p.move) {
    mixer = new AnimationMixer(root);
    moveAction = mixer.clipAction(p.move);
    attackAction = p.attack ? mixer.clipAction(p.attack) : null;
    moveAction.play();
  }
  return { prepared: p, group, root, materials, mixer, moveAction, attackAction, state: "move", flash: false };
}

// Puts a pooled instance back to its starting look before a new zombie wears it.
function resetInstance(inst: Instance, phase: number, speed: number): void {
  setFlash(inst, false);
  inst.state = "move";
  if (inst.mixer && inst.moveAction) {
    inst.attackAction?.stop();
    inst.moveAction.reset().play();
    // a faster zombie plays the walk faster, so its feet keep up with how far it actually moves
    inst.moveAction.timeScale = Math.min(3, Math.max(0.5, speed / (inst.prepared.def.clipSpeed ?? 2.2)));
    inst.mixer.setTime(phase); // different zombies start at different points of the walk cycle
  }
  inst.group.rotation.set(0, 0, 0);
  inst.group.scale.setScalar(1);
}

function setFlash(inst: Instance, on: boolean): void {
  if (inst.flash === on) return;
  inst.flash = on;
  for (const m of inst.materials) {
    const std = m as MeshStandardMaterial;
    if (std.emissive) {
      std.emissive.setHex(on ? 0xffffff : 0x000000);
      std.emissiveIntensity = on ? 0.6 : 0;
    }
  }
}

function destroyInstance(inst: Instance): void {
  inst.mixer?.stopAllAction();
  inst.mixer?.uncacheRoot(inst.root);
  inst.materials.forEach((m) => m.dispose());
  inst.group.removeFromParent();
}

export default function ZombieModelsView({ manager, castShadow }: { manager: GameManager; castShadow: boolean }) {
  const { gl, scene, camera } = useThree();
  const gltfs = useLoader(GLTFLoader, URLS) as GLTF[];
  const prepared = useMemo(() => {
    const out = new Map<string, Prepared>();
    Object.values(ZOMBIE_MODELS).forEach((def, i) => out.set(def.id, prepare(def, gltfs[i])));
    return out;
  }, [gltfs]);

  const rootRef = useRef<Group>(null);
  const free = useRef(new Map<string, Instance[]>());
  const active = useRef(new Map<string, Instance>());
  const seen = useRef(new Set<string>());
  const lastTime = useRef(0);
  const all = useRef<Instance[]>([]);

  // Build the pool, make the shaders compile now (not at the first spawn), then hide everything.
  useEffect(() => {
    const holder = rootRef.current;
    if (!holder) return;
    const freeLists = free.current;
    for (const p of prepared.values()) {
      const list: Instance[] = [];
      for (let i = 0; i < PREWARM; i++) {
        const inst = createInstance(p, castShadow);
        inst.group.visible = true; // visible only so that gl.compile below sees it
        holder.add(inst.group);
        list.push(inst);
        all.current.push(inst);
      }
      freeLists.set(p.def.id, list);
    }
    gl.compile(scene, camera);
    for (const inst of all.current) inst.group.visible = false;

    const instances = all.current;
    const activeMap = active.current;
    return () => {
      instances.forEach(destroyInstance);
      instances.length = 0;
      freeLists.clear();
      activeMap.clear();
      // the loaded files are no longer needed: release their GPU memory and drop them from the loader cache
      gltfs.forEach((g) => disposeModel(g.scene));
      useLoader.clear(GLTFLoader, URLS);
    };
  }, [prepared, gltfs, gl, scene, camera, castShadow]);

  function acquire(z: Zombie): Instance | null {
    const holder = rootRef.current;
    if (!holder) return null;
    const def = modelFor(z.kind, z.variant);
    const p = prepared.get(def.id);
    if (!p) return null;
    let inst = free.current.get(def.id)?.pop();
    if (!inst) {
      inst = createInstance(p, castShadow); // the pool ran dry (a big wave): grow it once, then it is reused
      holder.add(inst.group);
      all.current.push(inst);
    }
    resetInstance(inst, (z.variant % 7) * 0.57, z.speed);
    inst.group.visible = true;
    return inst;
  }

  function release(inst: Instance): void {
    inst.group.visible = false;
    free.current.get(inst.prepared.def.id)?.push(inst);
  }

  useFrame(() => {
    // game time only advances while playing, so walking and biting freeze on pause
    const dt = Math.max(0, manager.time - lastTime.current);
    lastTime.current = manager.time;
    const t = manager.time;
    const seenIds = seen.current;
    seenIds.clear();

    for (const z of manager.zombies) {
      seenIds.add(z.id);
      let inst = active.current.get(z.id);
      if (!inst) {
        const got = acquire(z);
        if (!got) continue;
        inst = got;
        active.current.set(z.id, inst);
      }

      const dying = z.state === "dying" ? Math.min(1, z.dyingFor / WAVE_RULES.dyingSeconds) : 0;
      const g = inst.group;

      if (inst.mixer) {
        if (z.state === "alive") {
          const want = z.attacking ? "attack" : "move";
          if (want !== inst.state && inst.moveAction && inst.attackAction) {
            const from = inst.state === "move" ? inst.moveAction : inst.attackAction;
            const to = want === "move" ? inst.moveAction : inst.attackAction;
            to.reset().play();
            from.crossFadeTo(to, 0.2, true);
            inst.state = want;
          }
          inst.mixer.update(dt);
        }
        g.position.set(z.x, -dying * 0.25, z.z);
        g.rotation.set(-dying * (Math.PI / 2), z.facing, 0);
      } else {
        // models without any clips: a lurching walk and a lunge when biting, done on the whole body (not used by the current models)
        const phase = t * z.speed * 2.4 + z.variant * 1.7;
        const alive = 1 - dying;
        const lunge = z.attacking && z.state === "alive" ? Math.sin(t * 9) * 0.18 + 0.12 : 0;
        g.position.set(z.x, Math.abs(Math.sin(phase)) * 0.05 * alive - dying * 0.25, z.z);
        g.rotation.set(-dying * (Math.PI / 2) + lunge, z.facing, Math.sin(phase) * 0.06 * alive);
      }
      g.scale.setScalar(1 - dying * 0.15);
      setFlash(inst, t < z.hitFlashUntil);
    }

    // zombies that are gone: give their instances back to the pool
    for (const [id, inst] of active.current) {
      if (!seenIds.has(id)) {
        release(inst);
        active.current.delete(id);
      }
    }
  });

  return <group ref={rootRef} />;
}

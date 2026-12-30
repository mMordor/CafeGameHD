"use client";

import { useEffect, useMemo, useRef } from "react";
import { BoxGeometry, BufferAttribute, Color, MeshStandardMaterial } from "three";
import type { BufferGeometry, Group } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useFrame } from "@react-three/fiber";
import type { GameManager } from "../engine/GameManager";
import { WAVE_RULES } from "../engine/ZombieConfig";
import type { ZombieKind } from "../engine/ZombieConfig";

// A fixed pool of zombie meshes (object pooling): slot i shows manager.zombies[i], or is hidden. Each zombie is ONE
// draw call (a merged low-poly body with vertex colours), so a full wave stays cheap on phones. The pool is built
// once; nothing is created or destroyed while playing.

function part(w: number, h: number, d: number, x: number, y: number, z: number, color: string): BoxGeometry {
  const g = new BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const c = new Color(color);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = c.r;
    colors[i + 1] = c.g;
    colors[i + 2] = c.b;
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));
  return g;
}

// A 1.8 m humanoid facing +z with both arms stretched out in front of it.
function buildZombieGeometry(): BufferGeometry {
  const parts = [
    part(0.17, 0.8, 0.2, -0.13, 0.4, 0, "#3b4252"), // left leg
    part(0.17, 0.8, 0.2, 0.13, 0.4, 0, "#3b4252"), // right leg
    part(0.5, 0.7, 0.28, 0, 1.15, 0, "#6f8a58"), // torso
    part(0.3, 0.3, 0.3, 0, 1.65, 0, "#9bb887"), // head
    part(0.12, 0.12, 0.6, -0.33, 1.3, 0.35, "#9bb887"), // left arm
    part(0.12, 0.12, 0.6, 0.33, 1.3, 0.35, "#9bb887"), // right arm
  ];
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error("could not merge the zombie geometry");
  return merged;
}

// Per-kind look: a uniform scale (the base model is 1.8 m tall) and a tint multiplied with the vertex colours.
const LOOK: Record<ZombieKind, { scale: number; tint: string }> = {
  normal: { scale: 1, tint: "#ffffff" },
  fast: { scale: 0.94, tint: "#f0ff9a" },
  tank: { scale: 1.28, tint: "#b9a0a0" },
};

export default function ZombiesView({ manager, castShadow }: { manager: GameManager; castShadow: boolean }) {
  const slots = manager.slots;
  const groups = useRef<(Group | null)[]>([]);
  const geometry = useMemo(buildZombieGeometry, []);
  const materials = useMemo(
    () => Array.from({ length: slots }, () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })),
    [slots]
  );
  const slotKind = useRef<(ZombieKind | null)[]>([]);
  const slotFlash = useRef<boolean[]>([]);

  useEffect(
    () => () => {
      geometry.dispose();
      materials.forEach((m) => m.dispose());
    },
    [geometry, materials]
  );

  useFrame(() => {
    const list = manager.zombies;
    const t = manager.time;
    for (let i = 0; i < slots; i++) {
      const g = groups.current[i];
      if (!g) continue;
      const z = list[i];
      if (!z) {
        g.visible = false;
        continue;
      }
      g.visible = true;

      const look = LOOK[z.kind];
      const mat = materials[i];
      if (slotKind.current[i] !== z.kind) {
        slotKind.current[i] = z.kind;
        mat.color.set(look.tint);
      }
      const flashing = t < z.hitFlashUntil;
      if (slotFlash.current[i] !== flashing) {
        // only touch the material when the flash state changes (parsing colours every frame adds up on phones)
        slotFlash.current[i] = flashing;
        mat.emissive.setHex(flashing ? 0xffffff : 0x000000);
        mat.emissiveIntensity = flashing ? 0.6 : 0;
      }

      const walkPhase = t * z.speed * 2.4 + i * 1.7;
      const dying = z.state === "dying" ? Math.min(1, z.dyingFor / WAVE_RULES.dyingSeconds) : 0;
      g.position.set(z.x, Math.abs(Math.sin(walkPhase)) * 0.05 * (1 - dying) - dying * 0.25, z.z);
      g.rotation.set(-dying * (Math.PI / 2), z.facing, Math.sin(walkPhase) * 0.05 * (1 - dying)); // falls backwards when dead
      g.scale.setScalar(look.scale * (1 - dying * 0.15));
    }
  });

  return (
    <>
      {materials.map((material, i) => (
        <group key={i} ref={(el) => { groups.current[i] = el; }} visible={false}>
          <mesh geometry={geometry} material={material} castShadow={castShadow} frustumCulled={false} />
        </group>
      ))}
    </>
  );
}

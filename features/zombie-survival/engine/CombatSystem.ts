// Hit detection: analytic ray tests against vertical cylinders (targets, zombies later, pillars,
// barrels) and rotated boxes (crates, walls). Pure maths: no three.js raycaster, so it is cheap on
// phones, testable with node --test, and shared by the weapon now and zombie attacks later.
import { OBSTACLES } from "./arenaLayout";
import type { Obstacle } from "./arenaLayout";
import { WEAPON } from "./GameConfig";

export type Vec3 = { x: number; y: number; z: number };
export type VerticalCylinder = { x: number; z: number; radius: number; yMin: number; yMax: number };
export type Box = { x: number; z: number; rotY: number; w: number; d: number; h: number };
// Anything the bullet can hit: a body standing on the floor.
export type Target = { id: string; x: number; z: number; radius: number; height: number };

export type HitResult =
  | { kind: "target"; id: string; distance: number }
  | { kind: "world"; distance: number }
  | null;

// Unit vector the camera faces for the given yaw/pitch (yaw 0, pitch 0 looks down −z; positive pitch is up).
export function aimDirection(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

// Distance along the ray to the first surface of the cylinder, or null. `dir` must be a unit vector.
export function rayHitCylinder(origin: Vec3, dir: Vec3, c: VerticalCylinder, maxDist: number): number | null {
  let best = Infinity;
  const ox = origin.x - c.x;
  const oz = origin.z - c.z;
  const r2 = c.radius * c.radius;

  // side surface: solve |o_xz + t·d_xz|² = r²
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a > 1e-12) {
    const b = 2 * (ox * dir.x + oz * dir.z);
    const k = ox * ox + oz * oz - r2;
    const disc = b * b - 4 * a * k;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
        if (t > 1e-6) {
          const y = origin.y + dir.y * t;
          if (y >= c.yMin && y <= c.yMax && t < best) best = t;
        }
      }
    }
  }
  // top and bottom caps
  if (Math.abs(dir.y) > 1e-9) {
    for (const py of [c.yMin, c.yMax]) {
      const t = (py - origin.y) / dir.y;
      if (t > 1e-6 && t < best) {
        const px = ox + dir.x * t;
        const pz = oz + dir.z * t;
        if (px * px + pz * pz <= r2) best = t;
      }
    }
  }
  return best <= maxDist ? best : null;
}

// Distance to the first face of a box standing on the floor (y from 0 to h), rotated by rotY. Slab method
// in the box's own axes (same rotation convention as the collision code).
export function rayHitBox(origin: Vec3, dir: Vec3, b: Box, maxDist: number): number | null {
  const c = Math.cos(b.rotY);
  const s = Math.sin(b.rotY);
  const dx = origin.x - b.x;
  const dz = origin.z - b.z;
  const o = [dx * c - dz * s, origin.y, dx * s + dz * c];
  const d = [dir.x * c - dir.z * s, dir.y, dir.x * s + dir.z * c];
  const lo = [-b.w / 2, 0, -b.d / 2];
  const hi = [b.w / 2, b.h, b.d / 2];

  let tMin = 0;
  let tMax = maxDist;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < lo[i] || o[i] > hi[i]) return null; // parallel to this slab and outside it
    } else {
      let t1 = (lo[i] - o[i]) / d[i];
      let t2 = (hi[i] - o[i]) / d[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return null;
    }
  }
  return tMin > 1e-6 ? tMin : null; // origin inside the box is not a hit (the player is never inside one)
}

function obstacleHit(origin: Vec3, dir: Vec3, o: Obstacle, maxDist: number): number | null {
  return o.kind === "box"
    ? rayHitBox(origin, dir, o, maxDist)
    : rayHitCylinder(origin, dir, { x: o.x, z: o.z, radius: o.radius, yMin: 0, yMax: o.h }, maxDist);
}

// One bullet: the nearest thing along the ray wins, so cover blocks shots to whatever is behind it.
export function hitscan(
  origin: Vec3,
  dir: Vec3,
  targets: readonly Target[],
  obstacles: readonly Obstacle[] = OBSTACLES,
  maxDist: number = WEAPON.range
): HitResult {
  let worldT = Infinity;
  for (const o of obstacles) {
    const t = obstacleHit(origin, dir, o, maxDist);
    if (t !== null && t < worldT) worldT = t;
  }
  let targetT = Infinity;
  let targetId: string | null = null;
  for (const tg of targets) {
    const t = rayHitCylinder(origin, dir, { x: tg.x, z: tg.z, radius: tg.radius, yMin: 0, yMax: tg.height }, maxDist);
    if (t !== null && t < targetT) {
      targetT = t;
      targetId = tg.id;
    }
  }
  if (targetId !== null && targetT < worldT) return { kind: "target", id: targetId, distance: targetT };
  if (worldT !== Infinity) return { kind: "world", distance: worldT };
  return null;
}

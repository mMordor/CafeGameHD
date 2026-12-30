// Optional touch aim assist (see AIM_ASSIST in GameConfig for the philosophy). Pure maths: given where the player
// is looking and where the zombies are, it returns a small yaw/pitch nudge for this frame — or nothing.
import { aimDirection, hitscan } from "./CombatSystem";
import type { Target, Vec3 } from "./CombatSystem";
import { OBSTACLES } from "./arenaLayout";
import type { Obstacle } from "./arenaLayout";
import { AIM_ASSIST, WEAPON } from "./GameConfig";

export type AssistResult = { dYaw: number; dPitch: number; targetId: string | null };

const wrapPi = (a: number): number => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

export function computeAssist(a: {
  origin: Vec3;
  yaw: number;
  pitch: number;
  targets: readonly Target[]; // living zombies only
  lookSpeed: number; // rad/s of the player's own swiping
  dt: number;
  obstacles?: readonly Obstacle[];
  config?: typeof AIM_ASSIST;
}): AssistResult {
  const cfg = a.config ?? AIM_ASSIST;
  const none: AssistResult = { dYaw: 0, dPitch: 0, targetId: null };

  // the faster the player swipes, the less the assist does; at full swipe speed it is off
  const control = 1 - Math.min(1, a.lookSpeed / cfg.lookSpeedOff);
  if (control <= 0 || a.dt <= 0) return none;

  const dir = aimDirection(a.yaw, a.pitch);
  let best: { angle: number; id: string; vx: number; vy: number; vz: number; dist: number } | null = null;

  for (const t of a.targets) {
    const vx = t.x - a.origin.x;
    const vy = Math.min(cfg.aimHeight, t.height * 0.65) - a.origin.y;
    const vz = t.z - a.origin.z;
    const dist = Math.hypot(vx, vy, vz);
    if (dist < 0.5 || dist > WEAPON.range) continue;

    const cos = (dir.x * vx + dir.y * vy + dir.z * vz) / dist;
    const angle = Math.acos(Math.min(1, Math.max(-1, cos)));
    if (angle > cfg.maxAngle + Math.atan(t.radius / dist)) continue; // not close to the crosshair
    if (best && angle >= best.angle) continue; // someone else is closer to it

    // never help through cover: the bullet toward this zombie must actually reach it
    const los = hitscan(a.origin, { x: vx / dist, y: vy / dist, z: vz / dist }, [t], a.obstacles ?? OBSTACLES, dist + 1);
    if (!los || los.kind !== "target") continue;
    best = { angle, id: t.id, vx, vy, vz, dist };
  }
  if (!best) return none;

  const diffYaw = wrapPi(Math.atan2(-best.vx, -best.vz) - a.yaw);
  const diffPitch = Math.asin(Math.max(-1, Math.min(1, best.vy / best.dist))) - a.pitch;

  const pull = Math.min(1, cfg.pullPerSecond * a.dt) * control;
  const cap = cfg.maxPullPerSecond * a.dt;
  const limit = (v: number) => Math.max(-cap, Math.min(cap, v));
  return { dYaw: limit(diffYaw * pull), dPitch: limit(diffPitch * pull), targetId: best.id };
}

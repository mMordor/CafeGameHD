// Zombie state and its simple chase-and-attack AI. Pure maths, no rendering: a zombie walks straight at
// the player, slides around obstacles, spreads out from other zombies, and swings when in reach.
// There is deliberately no path finding; a "stuck" check makes a blocked zombie detour instead.
import { isPathClear, resolveMovement } from "./arenaLayout";
import type { Obstacle } from "./arenaLayout";
import type { Target } from "./CombatSystem";
import { WAVE_RULES, ZOMBIE_TYPES } from "./ZombieConfig";
import type { ZombieKind } from "./ZombieConfig";

export type Zombie = Target & {
  kind: ZombieKind;
  health: number;
  maxHealth: number;
  speed: number;
  damage: number;
  attackRange: number;
  attackCooldown: number;
  cooldownLeft: number; // seconds until the next swing
  variant: number; // picks which 3D model of its kind it wears (see modelFor); derived from the id, so no random numbers are spent
  attacking: boolean; // true while in reach of the player (for the bite animation)
  state: "alive" | "dying";
  dyingFor: number;
  hitFlashUntil: number;
  facing: number; // yaw the model should face (towards the player)
  // steering
  sidestep: number; // small constant heading offset so zombies do not queue in a perfect line
  losAt: number; // game time of the next "is the way to the player clear?" check
  losClear: boolean; // result of that check: false = go around instead of beelining
  detourSign: number;
  stuckCount: number; // consecutive "blocked" checks; resets once the zombie moves freely
  checkX: number;
  checkZ: number;
  checkAt: number;
};

const WINDUP = 0.4; // delay between reaching the player and the first swing

export function createZombie(id: string, kind: ZombieKind, x: number, z: number, wave: number, rng: () => number = Math.random): Zombie {
  const t = ZOMBIE_TYPES[kind];
  const health = Math.round(t.health * (1 + WAVE_RULES.healthPerWave * (wave - 1)));
  const speedMul = Math.min(WAVE_RULES.maxSpeedMul, 1 + WAVE_RULES.speedPerWave * (wave - 1));
  return {
    id, x, z, radius: t.radius, height: t.height,
    kind, health, maxHealth: health,
    speed: t.speed * speedMul, damage: t.damage, attackRange: t.attackRange, attackCooldown: t.attackCooldown,
    cooldownLeft: WINDUP, variant: Number(id.replace(/\D/g, "")) || 0, attacking: false, state: "alive", dyingFor: 0, hitFlashUntil: 0, facing: 0,
    sidestep: (rng() - 0.5) * 0.5, // ±0.25 rad
    losAt: 0, losClear: true, detourSign: rng() < 0.5 ? -1 : 1, stuckCount: 0, checkX: x, checkZ: z, checkAt: 0,
  };
}

export const isAlive = (z: Zombie): boolean => z.state === "alive";

export type PlayerBody = { x: number; z: number; radius: number };

// Moves/attacks for one frame. Returns true when the zombie lands a hit this frame (damage = z.damage).
export function updateZombie(z: Zombie, dt: number, now: number, player: PlayerBody, obstacles: readonly Obstacle[]): boolean {
  if (z.state !== "alive") return false;

  const dx = player.x - z.x;
  const dz = player.z - z.z;
  const dist = Math.hypot(dx, dz);
  z.facing = Math.atan2(dx, dz);
  const reach = z.radius + player.radius + z.attackRange;

  if (dist <= reach) {
    // in reach: stand and swing
    z.attacking = true;
    z.cooldownLeft -= dt;
    if (z.cooldownLeft <= 0) {
      z.cooldownLeft = z.attackCooldown;
      return true;
    }
    return false;
  }
  z.attacking = false;
  z.cooldownLeft = Math.max(z.cooldownLeft, WINDUP); // re-arm the windup after the player slips away

  // Is the straight way to the player free? (a few times a second is plenty). If not, the zombie walks at an
  // angle to its goal, which makes it slide along the blocking wall until the way opens up, then it beelines.
  if (now >= z.losAt) {
    z.losClear = isPathClear(z, player, z.radius + 0.05, obstacles);
    z.losAt = now + 0.25;
  }

  // Safety net for dead-end corners: if the zombie barely moved in half a second it tries the other side.
  if (now - z.checkAt >= 0.5) {
    if (z.checkAt > 0) {
      if (Math.hypot(z.x - z.checkX, z.z - z.checkZ) < z.speed * 0.5 * 0.35) {
        z.stuckCount += 1;
        if (z.stuckCount % 3 === 0) z.detourSign = -z.detourSign;
      } else {
        z.stuckCount = 0;
      }
    }
    z.checkX = z.x;
    z.checkZ = z.z;
    z.checkAt = now;
  }

  const heading = Math.atan2(dz, dx) + z.sidestep + (z.losClear ? 0 : z.detourSign * 1.0);
  const step = Math.min(z.speed * dt, dist - reach + 0.05); // never walk past the player
  const next = resolveMovement({ x: z.x + Math.cos(heading) * step, z: z.z + Math.sin(heading) * step }, z.radius, obstacles);
  z.x = next.x;
  z.z = next.z;
  return false;
}

// Pushes overlapping zombies apart so a crowd spreads around the player instead of stacking on one spot.
export function separateZombies(list: readonly Zombie[]): void {
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.state !== "alive") continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (b.state !== "alive") continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const min = (a.radius + b.radius) * 0.9;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-6 ? dx / d : 1; // exactly on top of each other: any direction
      const nz = d > 1e-6 ? dz / d : 0;
      const push = (min - d) / 2;
      a.x -= nx * push;
      a.z -= nz * push;
      b.x += nx * push;
      b.z += nz * push;
    }
  }
}

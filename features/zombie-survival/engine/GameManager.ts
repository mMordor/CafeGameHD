// The game rules in one rendering-free place: player stats, waves, spawning, zombies and combat.
// The 3D layer only calls update()/fire() each frame and reacts to the returned events, so every rule
// here can be tested with plain node. `rng` is injectable to make tests deterministic.
import { OBSTACLES, resolveMovement } from "./arenaLayout";
import type { Obstacle } from "./arenaLayout";
import { hitscan } from "./CombatSystem";
import type { HitResult, Vec3 } from "./CombatSystem";
import { PLAYER } from "./GameConfig";
import { REVIVAL } from "./ShopConfig";
import { checkPurchase, computeStats, getItem, hasEffect, isInstantOnly, neutralStats } from "./UpgradeSystem";
import type { PurchaseCheck, StatBlock } from "./UpgradeSystem";
import { WAVE_RULES, ZOMBIE_TYPES } from "./ZombieConfig";
import type { ZombieKind } from "./ZombieConfig";
import { createZombie, isAlive, separateZombies, updateZombie } from "./ZombieAI";
import type { Zombie } from "./ZombieAI";

export type GameStatus = "playing" | "intermission" | "gameover";
export type WavePhase = "countdown" | "active" | "cleared";

export type GameEvent =
  | { type: "waveStarting"; wave: number }
  | { type: "waveStarted"; wave: number }
  | { type: "zombieSpawned"; kind: ZombieKind }
  | { type: "zombieHit"; kind: ZombieKind; killed: boolean }
  | { type: "zombieKilled"; kind: ZombieKind; score: number; coins: number }
  | { type: "playerHurt"; amount: number }
  | { type: "waveCleared"; wave: number; bonusCoins: number; bonusScore: number }
  | { type: "playerRevived" }
  | { type: "playerDied" };

// Returned when nothing happened. Frozen so a caller can never push into the shared list.
const NO_EVENTS: GameEvent[] = Object.freeze([]) as unknown as GameEvent[];

export type WaveComposition = Record<ZombieKind, number>;

// Pure: how many of each kind wave `wave` contains.
export function waveComposition(wave: number): WaveComposition {
  const r = WAVE_RULES;
  return {
    normal: Math.round(r.baseNormal + r.normalPerWave * (wave - 1)),
    fast: wave >= r.fastFromWave ? Math.round(r.fastPerWave * (wave - r.fastFromWave + 1)) : 0,
    tank: wave >= r.tankFromWave ? Math.floor((wave - r.tankFromWave) / r.tankEveryWaves) + 1 : 0,
  };
}

export const spawnInterval = (wave: number): number =>
  Math.max(WAVE_RULES.spawnIntervalMin, WAVE_RULES.spawnIntervalStart - WAVE_RULES.spawnIntervalDropPerWave * (wave - 1));

// The order zombies enter in: all kinds mixed (Fisher–Yates shuffle).
export function buildQueue(wave: number, rng: () => number): ZombieKind[] {
  const c = waveComposition(wave);
  const q: ZombieKind[] = [
    ...Array<ZombieKind>(c.normal).fill("normal"),
    ...Array<ZombieKind>(c.fast).fill("fast"),
    ...Array<ZombieKind>(c.tank).fill("tank"),
  ];
  for (let i = q.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [q[i], q[j]] = [q[j], q[i]];
  }
  return q;
}

export type ManagerOptions = { maxAlive: number; rng?: () => number; obstacles?: readonly Obstacle[] };

export class GameManager {
  // (typed explicitly: PLAYER is `as const`, so inference would pin health to the literal type 100)
  readonly player: { health: number; maxHealth: number; score: number; coins: number; coinsEarned: number; kills: number } = {
    health: PLAYER.maxHealth, maxHealth: PLAYER.maxHealth, score: 0, coins: 0, coinsEarned: 0, kills: 0,
  };
  // Items bought in the shop for the next wave. They expire when that wave is cleared (see expireBuffs).
  purchased: string[] = [];
  stats: StatBlock = neutralStats(); // player stats derived from `purchased`
  revivalUsed = false;
  invulnerableUntil = 0; // game time: right after a revival the player cannot be hurt for a moment
  zombies: Zombie[] = [];
  wave = 1;
  phase: WavePhase = "countdown";
  countdown: number = WAVE_RULES.countdownSeconds;
  status: GameStatus = "playing";
  time = 0; // seconds of actual play
  queue: ZombieKind[] = [];

  private readonly baseMaxHealth = PLAYER.maxHealth;
  private spawnTimer = 0;
  private nextId = 1;
  private readonly maxAlive: number;
  private readonly rng: () => number;
  private readonly obstacles: readonly Obstacle[];
  private pending: GameEvent[] = [];

  constructor(opts: ManagerOptions) {
    this.maxAlive = opts.maxAlive;
    this.rng = opts.rng ?? Math.random;
    this.obstacles = opts.obstacles ?? OBSTACLES;
    this.beginWave(1);
    this.pending = []; // the opening wave is the initial state, not an event
  }

  get aliveCount(): number {
    let n = 0; // a plain loop: this runs every frame and must not allocate (garbage collection hitches on phones)
    for (const z of this.zombies) if (z.state === "alive") n++;
    return n;
  }

  // Zombies still to be beaten in this wave (waiting to enter + on the field).
  get remaining(): number {
    return this.queue.length + this.aliveCount;
  }

  get revivalReady(): boolean {
    return (
      !this.revivalUsed &&
      this.purchased.some((id) => {
        const item = getItem(id);
        return !!item && hasEffect(item, "revival");
      })
    );
  }

  get invulnerable(): boolean {
    return this.time < this.invulnerableUntil;
  }

  get slots(): number {
    return this.maxAlive + WAVE_RULES.extraSlots;
  }

  private beginWave(n: number): void {
    this.wave = n;
    this.queue = buildQueue(n, this.rng);
    this.phase = "countdown";
    this.countdown = WAVE_RULES.countdownSeconds;
    this.spawnTimer = 0;
    this.status = "playing";
    this.pending.push({ type: "waveStarting", wave: n });
  }

  // Recomputes the stats from the purchased items and keeps health consistent with the new maximum: extra maximum
  // health arrives already filled, and when it expires the current health is capped at the normal maximum.
  private applyStats(): void {
    const oldMax = this.player.maxHealth;
    this.stats = computeStats(this.purchased);
    const newMax = this.baseMaxHealth + this.stats.maxHealthBonus;
    this.player.maxHealth = newMax;
    this.player.health = newMax > oldMax ? this.player.health + (newMax - oldMax) : Math.min(this.player.health, newMax);
  }

  // Everything bought for a wave ends with that wave (an unused revival too).
  private expireBuffs(): void {
    this.purchased = [];
    this.revivalUsed = false;
    this.applyStats();
  }

  // Can this item be bought right now? (Used by the shop to enable/disable buttons and explain why.)
  checkPurchase(itemId: string): PurchaseCheck {
    return checkPurchase(itemId, {
      inShop: this.status === "intermission",
      coins: this.player.coins,
      healthIsFull: this.player.health >= this.player.maxHealth,
      purchased: this.purchased,
      revivalReady: this.revivalReady,
    });
  }

  // Buys an item between waves: pays, heals immediately, and registers wave-long effects. Never lets the wallet go negative.
  buy(itemId: string): PurchaseCheck {
    const check = this.checkPurchase(itemId);
    const item = getItem(itemId);
    if (!check.ok || !item) return check;
    this.player.coins -= item.price;
    for (const e of item.effects) {
      if (e.type !== "heal") continue;
      const basis = e.basis === "max" ? this.player.maxHealth : this.player.maxHealth - this.player.health;
      this.player.health = Math.min(this.player.maxHealth, this.player.health + Math.round(basis * e.fraction));
    }
    if (!isInstantOnly(item)) {
      this.purchased.push(itemId);
      if (hasEffect(item, "revival")) this.revivalUsed = false;
      this.applyStats();
    }
    return { ok: true };
  }

  // From the between-waves screen: begins the next wave's countdown.
  startNextWave(): void {
    if (this.status === "intermission") this.beginWave(this.wave + 1);
  }

  private pickSpawn(pose: { x: number; z: number }, radius: number): { x: number; z: number } {
    let best = { x: WAVE_RULES.spawnRingRadius, z: 0 };
    for (let i = 0; i < 24; i++) {
      const a = this.rng() * Math.PI * 2;
      const p = { x: Math.cos(a) * WAVE_RULES.spawnRingRadius, z: Math.sin(a) * WAVE_RULES.spawnRingRadius };
      best = p;
      const far = Math.hypot(p.x - pose.x, p.z - pose.z) >= WAVE_RULES.minSpawnDistance;
      const free = resolveMovement(p, radius + 0.3, this.obstacles);
      if (far && Math.abs(free.x - p.x) < 1e-6 && Math.abs(free.z - p.z) < 1e-6) return p;
    }
    return best;
  }

  private spawnOne(pose: { x: number; z: number }): void {
    const kind = this.queue.shift();
    if (!kind) return;
    const type = ZOMBIE_TYPES[kind];
    const p = this.pickSpawn(pose, type.radius);
    this.zombies.push(createZombie(`z${this.nextId++}`, kind, p.x, p.z, this.wave, this.rng));
    this.pending.push({ type: "zombieSpawned", kind });
  }

  private flush(): GameEvent[] {
    if (this.pending.length === 0) return NO_EVENTS; // most frames have no event: share one empty list instead of allocating
    const out = this.pending;
    this.pending = [];
    return out;
  }

  // One frame of game time. `pose` is the player's position. Returns what happened (for sound/HUD/UI).
  update(dt: number, pose: { x: number; z: number }): GameEvent[] {
    if (this.status !== "playing") return this.flush();
    this.time += dt;

    if (this.phase === "countdown") {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = "active";
        this.countdown = 0;
        this.pending.push({ type: "waveStarted", wave: this.wave });
      }
    } else if (this.phase === "active") {
      this.spawnTimer -= dt;
      if (this.queue.length > 0 && this.aliveCount < this.maxAlive && this.spawnTimer <= 0) {
        this.spawnOne(pose);
        this.spawnTimer = spawnInterval(this.wave);
      }
    }

    const body = { x: pose.x, z: pose.z, radius: PLAYER.bodyRadius };
    for (const z of this.zombies) {
      if (z.state === "dying") {
        z.dyingFor += dt;
        continue;
      }
      if (updateZombie(z, dt, this.time, body, this.obstacles)) {
        if (this.invulnerable) continue; // just revived: the swing is wasted
        const amount = z.damage * this.stats.damageTaken;
        this.player.health = Math.max(0, this.player.health - amount);
        this.pending.push({ type: "playerHurt", amount });
        if (this.player.health <= 0) {
          if (this.revivalReady) {
            // the "special wrap": one revival per purchase, with a short protected moment so nobody can re-kill at once
            this.revivalUsed = true;
            this.player.health = Math.max(1, Math.round(this.player.maxHealth * REVIVAL.healthFraction));
            this.invulnerableUntil = this.time + REVIVAL.invulnerableSeconds;
            for (const other of this.zombies) if (other.state === "alive") other.cooldownLeft = Math.max(other.cooldownLeft, 1);
            this.pending.push({ type: "playerRevived" });
          } else {
            this.status = "gameover";
            this.pending.push({ type: "playerDied" });
            return this.flush();
          }
        }
      }
    }
    separateZombies(this.zombies);

    // remove finished corpses in place (no new array per frame); if there are too many, the oldest corpses go first
    let keep = 0;
    for (const z of this.zombies) {
      if (z.state === "alive" || z.dyingFor < WAVE_RULES.dyingSeconds) this.zombies[keep++] = z;
    }
    this.zombies.length = keep;
    while (this.zombies.length > this.slots) {
      const i = this.zombies.findIndex((z) => z.state === "dying");
      if (i < 0) break;
      this.zombies.splice(i, 1);
    }

    // the wave is over once nobody is left to kill AND the last corpse has finished falling
    if (this.phase === "active" && this.queue.length === 0 && this.zombies.length === 0) {
      this.phase = "cleared";
      this.status = "intermission";
      const bonusCoins = Math.round((WAVE_RULES.clearBonusCoins + WAVE_RULES.clearBonusCoinsPerWave * this.wave) * this.stats.coinGain);
      const bonusScore = WAVE_RULES.clearBonusScorePerWave * this.wave;
      this.player.coins += bonusCoins;
      this.player.coinsEarned += bonusCoins;
      this.player.score += bonusScore;
      this.pending.push({ type: "waveCleared", wave: this.wave, bonusCoins, bonusScore });
      this.expireBuffs(); // the wave the items were bought for is over
    }
    return this.flush();
  }

  // One bullet from the player's eye. Damage, kills and rewards are applied here.
  fire(origin: Vec3, dir: Vec3, damage: number): { hit: HitResult; events: GameEvent[] } {
    if (this.status !== "playing") return { hit: null, events: [] };
    const hit = hitscan(origin, dir, this.zombies.filter(isAlive), this.obstacles);
    if (hit?.kind === "target") {
      const z = this.zombies.find((q) => q.id === hit.id);
      if (z && isAlive(z)) {
        z.health -= damage;
        z.hitFlashUntil = this.time + 0.08;
        const killed = z.health <= 0;
        this.pending.push({ type: "zombieHit", kind: z.kind, killed });
        if (killed) {
          z.state = "dying";
          z.dyingFor = 0;
          const type = ZOMBIE_TYPES[z.kind];
          const coins = Math.round(type.coins * this.stats.coinGain);
          this.player.kills += 1;
          this.player.score += type.score;
          this.player.coins += coins;
          this.player.coinsEarned += coins;
          this.pending.push({ type: "zombieKilled", kind: z.kind, score: type.score, coins });
        }
      }
    }
    return { hit, events: this.flush() };
  }
}

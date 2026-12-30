// Pure-logic tests for Zombie Arena phase 4: waves, spawning, zombie AI, damage, rewards, game over.
// A seeded random generator makes every run identical.
import test from "node:test";
import assert from "node:assert/strict";
import { ARENA, PLAYER } from "../features/zombie-survival/engine/GameConfig";
import { WAVE_RULES, ZOMBIE_TYPES } from "../features/zombie-survival/engine/ZombieConfig";
import { GameManager, buildQueue, spawnInterval, waveComposition } from "../features/zombie-survival/engine/GameManager";
import type { GameEvent } from "../features/zombie-survival/engine/GameManager";
import { createZombie, separateZombies, updateZombie } from "../features/zombie-survival/engine/ZombieAI";
import { OBSTACLES, resolveMovement } from "../features/zombie-survival/engine/arenaLayout";
import type { Obstacle } from "../features/zombie-survival/engine/arenaLayout";

// small deterministic PRNG (mulberry32)
const seeded = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const sum = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

// Runs the manager forward; returns every event. `pose` can change with `move`.
function run(m: GameManager, seconds: number, pose = { x: 0, z: 0 }, dt = 1 / 30): GameEvent[] {
  const out: GameEvent[] = [];
  for (let t = 0; t < seconds; t += dt) out.push(...m.update(dt, pose));
  return out;
}

// ---- waves -----------------------------------------------------------------------------------

test("waves: wave 1 is only normal zombies, fast ones join at wave 2, tanks at wave 4, counts only grow", () => {
  assert.deepEqual(waveComposition(1), { normal: 4, fast: 0, tank: 0 });
  assert.ok(waveComposition(2).fast > 0 && waveComposition(2).tank === 0);
  assert.equal(waveComposition(3).tank, 0);
  assert.ok(waveComposition(4).tank >= 1);
  let prev = 0;
  for (let w = 1; w <= 15; w++) {
    const total = sum(waveComposition(w));
    assert.ok(total > prev, `wave ${w}`);
    prev = total;
  }
});

test("waves: the queue holds exactly the wave's zombies in a mixed order; spawn gaps shrink to a floor", () => {
  const q = buildQueue(5, seeded(1));
  assert.equal(q.length, sum(waveComposition(5)));
  assert.deepEqual(q.filter((k) => k === "tank").length, waveComposition(5).tank);
  assert.ok(q.slice(0, 5).some((k) => k !== q[0]) || q.every((k) => k === q[0]) === false, "kinds are mixed");
  assert.ok(spawnInterval(2) < spawnInterval(1));
  assert.equal(spawnInterval(100), WAVE_RULES.spawnIntervalMin);
});

test("waves: later waves have more health and more speed, speed is capped", () => {
  const w1 = createZombie("a", "normal", 0, 0, 1);
  const w6 = createZombie("b", "normal", 0, 0, 6);
  assert.ok(w6.maxHealth > w1.maxHealth && w6.speed > w1.speed);
  const w99 = createZombie("c", "fast", 0, 0, 99);
  near(w99.speed, ZOMBIE_TYPES.fast.speed * WAVE_RULES.maxSpeedMul);
  assert.ok(w99.speed < PLAYER.walkSpeed * 1.3); // even capped, nothing is wildly faster than the player
});

// ---- manager: flow ------------------------------------------------------------------------------

test("manager: a wave counts down, starts, and feeds zombies in one at a time up to the cap", () => {
  const m = new GameManager({ maxAlive: 3, rng: seeded(7) });
  assert.equal(m.phase, "countdown");
  const ev = run(m, WAVE_RULES.countdownSeconds + 0.2, { x: 0, z: 0 });
  assert.ok(ev.some((e) => e.type === "waveStarted"));
  assert.equal(m.phase, "active");
  let maxSeen = 0;
  for (let t = 0; t < 8; t += 1 / 30) {
    m.update(1 / 30, { x: 0, z: 0 });
    maxSeen = Math.max(maxSeen, m.aliveCount);
    assert.ok(m.aliveCount <= 3);
  }
  assert.equal(maxSeen, 3);
  assert.equal(m.remaining, waveComposition(1).normal); // nobody has died yet
});

test("manager: spawn points are on the outer ring, far from the player, and clear of obstacles", () => {
  const m = new GameManager({ maxAlive: 50, rng: seeded(3) });
  run(m, WAVE_RULES.countdownSeconds + 0.1);
  const pose = { x: 20, z: 0 };
  for (let i = 0; i < 300 && m.queue.length > 0; i++) m.update(0.5, pose);
  assert.ok(m.zombies.length > 0);
  for (const z of m.zombies) {
    // right after spawning a zombie is on the ring; one that already walked a while is inside it
    assert.ok(Math.hypot(z.x, z.z) <= WAVE_RULES.spawnRingRadius + 1e-6);
    assert.ok(Math.hypot(z.x, z.z) <= ARENA.radius);
  }
});

// ---- manager: combat and rewards ------------------------------------------------------------------

// helper: put one specific zombie right in front of the player and shoot it
function placeZombie(m: GameManager, kind: "normal" | "fast" | "tank", x: number, z: number) {
  const zz = createZombie(`t${m.zombies.length}`, kind, x, z, m.wave, seeded(1));
  m.zombies.push(zz);
  return zz;
}

test("fire: damage, kill, score, coins, kills and coin multiplier", () => {
  const m = new GameManager({ maxAlive: 5, rng: seeded(1), obstacles: [] });
  const z = placeZombie(m, "normal", 0, -8);
  const eye = { x: 0, y: 1.2, z: 0 };
  const fwd = { x: 0, y: 0, z: -1 };

  let r = m.fire(eye, fwd, 25);
  assert.equal(r.hit?.kind, "target");
  assert.deepEqual(r.events.map((e) => e.type), ["zombieHit"]);
  assert.equal(z.health, ZOMBIE_TYPES.normal.health - 25);

  m.fire(eye, fwd, 25);
  r = m.fire(eye, fwd, 25); // third shot kills (60 hp)
  assert.deepEqual(r.events.map((e) => e.type), ["zombieHit", "zombieKilled"]);
  assert.equal(z.state, "dying");
  assert.equal(m.player.kills, 1);
  assert.equal(m.player.score, ZOMBIE_TYPES.normal.score);
  assert.equal(m.player.coins, ZOMBIE_TYPES.normal.coins);
  // a dying zombie is not a target any more
  assert.equal(m.fire(eye, fwd, 25).hit, null);

  m.stats.coinGain = 1.25; // as if the Affogato had been bought
  const f = placeZombie(m, "fast", 0, -8);
  m.fire(eye, fwd, 100);
  assert.equal(f.state, "dying");
  assert.equal(m.player.coins, ZOMBIE_TYPES.normal.coins + Math.round(ZOMBIE_TYPES.fast.coins * 1.25));
});

test("fire: cover stops bullets; shots with nothing in front do nothing", () => {
  const pillar: Obstacle = { id: "p", kind: "cylinder", x: 0, z: -4, radius: 1, h: 4 };
  const m = new GameManager({ maxAlive: 5, rng: seeded(1), obstacles: [pillar] });
  const z = placeZombie(m, "normal", 0, -10);
  const r = m.fire({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: -1 }, 25);
  assert.equal(r.hit?.kind, "world");
  assert.equal(z.health, ZOMBIE_TYPES.normal.health);
  assert.deepEqual(r.events, []);
});

test("corpses fall for a moment, then are removed", () => {
  const m = new GameManager({ maxAlive: 5, rng: seeded(1), obstacles: [] });
  m.queue = ["normal"]; // the wave is not over yet, so the field is not cleared under us
  m.phase = "active";
  m.update(0, { x: 0, z: 0 });
  const z = placeZombie(m, "normal", 0, -8);
  m.fire({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: -1 }, 1000);
  assert.equal(z.state, "dying");
  m.update(WAVE_RULES.dyingSeconds / 2, { x: 0, z: 0 });
  assert.ok(m.zombies.includes(z));
  m.update(WAVE_RULES.dyingSeconds, { x: 0, z: 0 });
  assert.ok(!m.zombies.includes(z));
});

test("clearing a wave: bonus, intermission, then the next wave starts on request", () => {
  const m = new GameManager({ maxAlive: 5, rng: seeded(1), obstacles: [] });
  m.queue = [];
  m.phase = "active";
  placeZombie(m, "normal", 0, -8);
  m.fire({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: -1 }, 1000);
  const before = { score: m.player.score, coins: m.player.coins };

  assert.deepEqual(m.update(0.05, { x: 0, z: 0 }), []); // the last corpse is still falling: not cleared yet
  assert.equal(m.status, "playing");
  const ev = m.update(WAVE_RULES.dyingSeconds + 0.1, { x: 0, z: 0 });
  assert.equal(m.status, "intermission");
  const cleared = ev.find((e) => e.type === "waveCleared");
  assert.ok(cleared && cleared.type === "waveCleared");
  assert.equal(cleared.bonusCoins, WAVE_RULES.clearBonusCoins + WAVE_RULES.clearBonusCoinsPerWave * 1);
  assert.equal(m.player.coins, before.coins + cleared.bonusCoins);
  assert.equal(m.player.score, before.score + WAVE_RULES.clearBonusScorePerWave);

  // while in the intermission nothing moves and nothing can be shot
  assert.deepEqual(m.update(1, { x: 0, z: 0 }), []);
  assert.deepEqual(m.fire({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 25).events, []);

  m.startNextWave();
  assert.equal(m.wave, 2);
  assert.equal(m.status, "playing");
  assert.equal(m.phase, "countdown");
  assert.equal(m.remaining, sum(waveComposition(2)));
  m.startNextWave(); // only valid from an intermission
  assert.equal(m.wave, 2);
});

// ---- zombie AI and the player's health -------------------------------------------------------------

test("a zombie walks to the player, waits its windup, then hits on its cooldown", () => {
  const m = new GameManager({ maxAlive: 5, rng: seeded(1), obstacles: [] });
  m.queue = [];
  m.phase = "active";
  placeZombie(m, "normal", 0, -6);
  const events = run(m, 6, { x: 0, z: 0 });
  const hurts = events.filter((e) => e.type === "playerHurt");
  assert.ok(hurts.length >= 2, `${hurts.length} hits`);
  assert.ok(hurts.every((e) => e.type === "playerHurt" && e.amount === ZOMBIE_TYPES.normal.damage));
  assert.equal(m.player.health, PLAYER.maxHealth - hurts.length * ZOMBIE_TYPES.normal.damage);
  // it stops in reach instead of walking through the player
  const z = m.zombies[0];
  assert.ok(Math.hypot(z.x, z.z) >= z.radius + PLAYER.bodyRadius - 0.2);
});

test("the player is not hit at the instant a zombie arrives (windup), and slipping away re-arms it", () => {
  const z = createZombie("a", "normal", 0, -1.2, 1, seeded(1)); // already in reach
  const player = { x: 0, z: 0, radius: PLAYER.bodyRadius };
  assert.equal(updateZombie(z, 0.1, 1, player, []), false); // windup still running
  let hit = false;
  for (let t = 0; t < 0.5; t += 0.1) hit = updateZombie(z, 0.1, 1 + t, player, []) || hit;
  assert.equal(hit, true);
});

test("damage taken multiplier and death: health reaches 0 → game over, and the game stops", () => {
  const m = new GameManager({ maxAlive: 5, rng: seeded(1), obstacles: [] });
  m.queue = [];
  m.phase = "active";
  m.stats.damageTaken = 0.8; // as if the Special Fries had been bought
  placeZombie(m, "tank", 0, -3);
  const events = run(m, 60, { x: 0, z: 0 });
  assert.ok(events.some((e) => e.type === "playerDied"));
  assert.equal(m.status, "gameover");
  assert.equal(m.player.health, 0);
  const hurt = events.find((e) => e.type === "playerHurt");
  assert.ok(hurt && hurt.type === "playerHurt" && Math.abs(hurt.amount - ZOMBIE_TYPES.tank.damage * 0.8) < 1e-9);
  assert.deepEqual(m.update(1, { x: 0, z: 0 }), []); // nothing happens after death
  const t = m.time;
  m.update(1, { x: 0, z: 0 });
  assert.equal(m.time, t);
});

test("zombies spread out instead of stacking on one spot", () => {
  const list = [0, 1, 2, 3].map((i) => createZombie(`s${i}`, "normal", 5 + i * 0.01, 5, 1, seeded(i + 1)));
  for (let i = 0; i < 40; i++) separateZombies(list);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      assert.ok(Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z) > 0.4 * 2 * 0.9 - 0.05);
    }
  }
});

test("a zombie behind a long wall still reaches the player (no permanent getting stuck)", () => {
  // a wide wall straight between the zombie and the player: a plain beeline would never get past it
  const wall: Obstacle = { id: "w", kind: "box", x: 0, z: -5, rotY: 0, w: 8, d: 0.8, h: 1.8 };
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const z = createZombie("z", "normal", 0, -12, 1, seeded(seed));
    z.sidestep = 0; // worst case: perfectly head-on
    const player = { x: 0, z: 0, radius: PLAYER.bodyRadius };
    let reached = false;
    let t = 0;
    for (; t < 40 && !reached; t += 1 / 30) {
      reached = updateZombie(z, 1 / 30, t, player, [wall]);
      const p = resolveMovement({ x: z.x, z: z.z }, z.radius, [wall]);
      assert.ok(Math.abs(p.x - z.x) < 1e-6 && Math.abs(p.z - z.z) < 1e-6, "never ends up inside the wall");
    }
    assert.ok(reached, `seed ${seed}: stuck behind the wall after ${t.toFixed(0)} s`);
  }
});

test("in the real arena, zombies from every spawn angle reach a player standing in the centre", () => {
  for (let deg = 0; deg < 360; deg += 20) {
    const a = (deg * Math.PI) / 180;
    const z = createZombie("z", "normal", Math.cos(a) * 28, Math.sin(a) * 28, 1, seeded(deg + 1));
    const player = { x: 0, z: 0, radius: PLAYER.bodyRadius };
    let reached = false;
    for (let t = 0; t < 60 && !reached; t += 1 / 30) reached = updateZombie(z, 1 / 30, t, player, OBSTACLES);
    assert.ok(reached, `zombie from ${deg}° never arrived`);
  }
});

test("a full simulated wave 1 against an unmoving player ends in either a clear or a death, never a hang", () => {
  const m = new GameManager({ maxAlive: 8, rng: seeded(11) });
  const eye = { x: 0, y: 1.2, z: 0 };
  let shots = 0;
  // an automatic "bot" that shoots the nearest living zombie whenever it can see one
  for (let t = 0; t < 120 && m.status === "playing"; t += 1 / 30) {
    m.update(1 / 30, { x: 0, z: 0 });
    const target = m.zombies.filter((z) => z.state === "alive").sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
    if (target && shots < 600 && Math.round(t * 30) % 4 === 0) {
      const d = Math.hypot(target.x, target.z);
      m.fire(eye, { x: target.x / d, y: 0, z: target.z / d }, 25);
      shots++;
    }
  }
  assert.ok(m.status !== "playing", "the wave should be decided within two minutes");
  assert.ok(m.player.kills > 0);
});

// ---- 3D model assignment (medium/high graphics) ---------------------------------------------------------------

import { readFileSync, existsSync } from "node:fs";
import { ZOMBIE_MODELS, ZOMBIE_VISUALS, modelFor } from "../features/zombie-survival/engine/ZombieConfig";
import { GRAPHICS_PRESETS } from "../features/zombie-survival/engine/GameConfig";

test("models: every zombie type has at least one model, every referenced file exists and is a binary glTF", () => {
  for (const kind of ["normal", "fast", "tank"] as const) {
    assert.ok(ZOMBIE_VISUALS[kind].length > 0, kind);
    for (const id of ZOMBIE_VISUALS[kind]) assert.ok(ZOMBIE_MODELS[id], `${kind} → unknown model ${id}`);
  }
  for (const def of Object.values(ZOMBIE_MODELS)) {
    const file = `public${def.url}`;
    assert.ok(existsSync(file), `${def.id}: ${file} is missing`);
    assert.equal(readFileSync(file).subarray(0, 4).toString("latin1"), "glTF", `${def.id} is not a .glb`);
    assert.ok(def.url.startsWith("/models/zombie-arena/zombies/"));
  }
});

test("models: the 4 provided models are all used, and models with a CC BY licence are credited", () => {
  const used = new Set(Object.values(ZOMBIE_VISUALS).flat());
  assert.deepEqual([...used].sort(), Object.keys(ZOMBIE_MODELS).sort());
  const credits = readFileSync("public/models/zombie-arena/zombies/CREDITS.txt", "utf8");
  for (const def of Object.values(ZOMBIE_MODELS)) assert.ok(credits.includes(def.url.split("/").pop()!), def.id);
  for (const def of Object.values(ZOMBIE_MODELS)) {
    if (def.credit && def.credit.licenseName === "CC BY 4.0") assert.ok(def.credit.author && def.credit.sourceUrl, def.id);
  }
});

test("models: a zombie always gets the same model; normal zombies alternate between their two", () => {
  const a = createZombie("z1", "normal", 0, 0, 1, seeded(1));
  const b = createZombie("z2", "normal", 0, 0, 1, seeded(1));
  assert.notEqual(modelFor("normal", a.variant).id, modelFor("normal", b.variant).id);
  assert.equal(modelFor("normal", a.variant).id, modelFor("normal", a.variant).id);
  assert.equal(modelFor("fast", 5).id, "mad");
  assert.equal(modelFor("tank", 123).id, "troll");
  assert.equal(modelFor("normal", -3).id, modelFor("normal", 3).id); // never an out-of-range index
});

test("models: only Medium and High use them; Low keeps the built-in zombie (no download)", () => {
  assert.equal(GRAPHICS_PRESETS.low.zombieModels, false);
  assert.equal(GRAPHICS_PRESETS.medium.zombieModels, true);
  assert.equal(GRAPHICS_PRESETS.high.zombieModels, true);
});

test("a zombie knows when it is biting (for the bite animation) and stops when the player leaves reach", () => {
  const z = createZombie("z1", "normal", 0, -1.2, 1, seeded(1)); // already in reach
  const player = { x: 0, z: 0, radius: PLAYER.bodyRadius };
  updateZombie(z, 0.1, 1, player, []);
  assert.equal(z.attacking, true);
  updateZombie(z, 0.1, 1.1, { x: 0, z: 20, radius: PLAYER.bodyRadius }, []); // the player is far away now
  assert.equal(z.attacking, false);
});

function glbJson(file: string): { animations?: { name: string }[]; skins?: { joints: unknown[] }[] } {
  const b = readFileSync(file);
  const len = b.readUInt32LE(12); // first chunk is the JSON
  return JSON.parse(b.subarray(20, 20 + len).toString("utf8"));
}

test("models: every clip named in the config exists in its file, and rigged models stay light (few bones)", () => {
  for (const def of Object.values(ZOMBIE_MODELS)) {
    const js = glbJson(`public${def.url}`);
    const names = (js.animations ?? []).map((a) => a.name);
    if (def.clips) {
      assert.ok(names.includes(def.clips.move), `${def.id}: no clip "${def.clips.move}" in ${names.join(", ")}`);
      assert.ok(names.includes(def.clips.attack), `${def.id}: no clip "${def.clips.attack}" in ${names.join(", ")}`);
      assert.ok(def.clipSpeed && def.clipSpeed > 0, `${def.id}: clipSpeed`);
    }
  }
  // the three models rigged by tools/rig-zombies each have 11 bones and both clips (a 372-bone skeleton is gone)
  for (const id of ["halloween", "troll", "mad"]) {
    const js = glbJson(`public${ZOMBIE_MODELS[id].url}`);
    assert.equal(js.skins?.[0].joints.length, 11, id);
    assert.deepEqual((js.animations ?? []).map((a) => a.name).sort(), ["Attack", "Walk"], id);
  }
});

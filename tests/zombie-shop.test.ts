// Phase 5 tests: the Cafe shop catalogue, stacking rules, purchase rules, wave-long buffs, revival, and the
// "every wave after the first one starts" regression (the status reporter that stopped the game after wave 2).
import test from "node:test";
import assert from "node:assert/strict";
import { PLAYER } from "../features/zombie-survival/engine/GameConfig";
import { REVIVAL, SHOP_CATEGORIES, SHOP_ITEMS, STAT_LIMITS } from "../features/zombie-survival/engine/ShopConfig";
import { checkPurchase, computeStats, getItem, isInstantOnly, neutralStats } from "../features/zombie-survival/engine/UpgradeSystem";
import { GameManager, waveComposition } from "../features/zombie-survival/engine/GameManager";
import { createStatusReporter } from "../features/zombie-survival/engine/StatusReporter";
import { createZombie } from "../features/zombie-survival/engine/ZombieAI";
import { WAVE_RULES, ZOMBIE_TYPES } from "../features/zombie-survival/engine/ZombieConfig";
import type { GameStatus } from "../features/zombie-survival/engine/GameManager";

const seeded = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const POSE = { x: 0, z: 0 };

// a manager standing in the shop (between waves) with the given wallet
function inShop(coins: number): GameManager {
  const m = new GameManager({ maxAlive: 8, rng: seeded(1), obstacles: [] });
  m.status = "intermission";
  m.phase = "cleared";
  m.player.coins = coins;
  return m;
}
// finishes the current wave instantly: nothing queued and nobody on the field
function clearWave(m: GameManager) {
  m.queue = [];
  m.zombies = [];
  m.phase = "active";
  m.update(0.1, POSE);
}

// ---- the catalogue exactly as specified ----------------------------------------------------------

test("catalogue: 3 categories with the 12 specified items, names in Persian, prices as designed", () => {
  assert.deepEqual(SHOP_CATEGORIES.map((c) => c.id), ["cold", "hot", "food"]);
  const expected: Record<string, [string, number][]> = {
    cold: [["آیس لته", 80], ["آب طالبی", 60], ["موهیتو", 100], ["شیک نوتلا", 150]],
    hot: [["کاپوچینو", 120], ["اسپرسو", 140], ["لته", 120], ["آفاگاتو", 180]],
    food: [["اسنک", 100], ["نودل", 220], ["سیب‌زمینی ویژه", 200], ["لقمهٔ دههٔ ۶۰", 300]],
  };
  for (const [cat, items] of Object.entries(expected)) {
    const have = SHOP_ITEMS.filter((i) => i.category === cat).map((i) => [i.nameFa, i.price]);
    assert.deepEqual(have, items, cat);
  }
  assert.equal(SHOP_ITEMS.length, 12);
  assert.equal(new Set(SHOP_ITEMS.map((i) => i.id)).size, 12);
  for (const i of SHOP_ITEMS) {
    assert.ok(i.descriptionFa.length > 5 && /[\u0600-\u06FF]/.test(i.descriptionFa), i.id);
    assert.ok(i.effects.length > 0 && i.price > 0);
  }
});

test("catalogue: every item's effect matches the design", () => {
  const stat = (id: string) => computeStats([id]);
  near(stat("ice-latte").moveSpeed, 1.15);
  near(stat("mojito").reloadTime, 0.8);
  near(stat("nutella-shake").damage, 1.2);
  near(stat("cappuccino").fireRate, 1.15);
  near(stat("espresso").moveSpeed, 1.1);
  near(stat("espresso").fireRate, 1.1);
  assert.equal(stat("latte").maxHealthBonus, 25);
  near(stat("affogato").coinGain, 1.25);
  assert.equal(stat("noodle").maxHealthBonus, 50);
  near(stat("special-fries").damageTaken, 0.8);
  assert.deepEqual(stat("cantaloupe-juice"), neutralStats()); // instant items change no stat
  assert.deepEqual(stat("snack"), neutralStats());
  assert.deepEqual(stat("sixties-wrap"), neutralStats());
  assert.equal(isInstantOnly(getItem("cantaloupe-juice")!), true);
  assert.equal(isInstantOnly(getItem("snack")!), true);
  assert.equal(isInstantOnly(getItem("sixties-wrap")!), false);
});

// ---- stacking ---------------------------------------------------------------------------------------

test("stacking: different items combine, results never pass the limits, unknown ids are ignored", () => {
  near(computeStats(["ice-latte", "espresso"]).moveSpeed, 1.15 * 1.1);
  near(computeStats(["cappuccino", "espresso"]).fireRate, 1.15 * 1.1);
  assert.equal(computeStats(["latte", "noodle"]).maxHealthBonus, 75);
  // absurd lists (the same item over and over) are clamped
  const many = (id: string) => Array<string>(20).fill(id);
  near(computeStats(many("nutella-shake")).damage, STAT_LIMITS.damage.max);
  near(computeStats(many("mojito")).reloadTime, STAT_LIMITS.reloadTime.min);
  near(computeStats(many("special-fries")).damageTaken, STAT_LIMITS.damageTaken.min);
  near(computeStats(many("affogato")).coinGain, STAT_LIMITS.coinGain.max);
  near(computeStats(many("ice-latte")).moveSpeed, STAT_LIMITS.moveSpeed.max);
  near(computeStats(many("cappuccino")).fireRate, STAT_LIMITS.fireRate.max);
  assert.equal(computeStats(many("noodle")).maxHealthBonus, STAT_LIMITS.maxHealth.max);
  assert.deepEqual(computeStats(["nope", ""]), neutralStats());
});

// ---- purchase rules -------------------------------------------------------------------------------------

test("checkPurchase: each rule, in isolation", () => {
  const base = { inShop: true, coins: 1000, healthIsFull: false, purchased: [] as string[], revivalReady: false };
  assert.deepEqual(checkPurchase("mojito", base), { ok: true });
  assert.deepEqual(checkPurchase("mojito", { ...base, inShop: false }), { ok: false, reason: "notInShop" });
  assert.deepEqual(checkPurchase("nope", base), { ok: false, reason: "unknown" });
  assert.deepEqual(checkPurchase("mojito", { ...base, coins: 99 }), { ok: false, reason: "insufficient" });
  assert.deepEqual(checkPurchase("mojito", { ...base, coins: 100 }), { ok: true }); // exactly enough
  assert.deepEqual(checkPurchase("mojito", { ...base, purchased: ["mojito"] }), { ok: false, reason: "owned" });
  assert.deepEqual(checkPurchase("snack", { ...base, healthIsFull: true }), { ok: false, reason: "healthFull" });
  assert.deepEqual(checkPurchase("snack", { ...base, purchased: ["snack"] }), { ok: true }); // instant items can be bought again
  assert.deepEqual(checkPurchase("sixties-wrap", { ...base, revivalReady: true }), { ok: false, reason: "revivalOwned" });
});

test("buying: the shop is closed during a wave, and the wallet can never go negative", () => {
  const playing = new GameManager({ maxAlive: 8, rng: seeded(1), obstacles: [] });
  playing.player.coins = 1000;
  assert.deepEqual(playing.buy("mojito"), { ok: false, reason: "notInShop" });
  assert.equal(playing.player.coins, 1000);

  const m = inShop(99);
  assert.deepEqual(m.buy("mojito"), { ok: false, reason: "insufficient" });
  assert.equal(m.player.coins, 99);
  assert.deepEqual(m.purchased, []);
});

test("buying: several different items in one visit, each only once", () => {
  const m = inShop(500);
  assert.deepEqual(m.buy("mojito"), { ok: true }); // 100
  assert.deepEqual(m.buy("cappuccino"), { ok: true }); // 120
  assert.deepEqual(m.buy("mojito"), { ok: false, reason: "owned" });
  assert.equal(m.player.coins, 500 - 100 - 120);
  assert.deepEqual(m.purchased, ["mojito", "cappuccino"]);
  near(m.stats.reloadTime, 0.8);
  near(m.stats.fireRate, 1.15);
});

// ---- healing -------------------------------------------------------------------------------------------------

test("heal items: 35% of max / half of what is missing, capped at max, refused at full health", () => {
  const m = inShop(1000);
  assert.deepEqual(m.buy("cantaloupe-juice"), { ok: false, reason: "healthFull" });
  m.player.health = 40;
  assert.deepEqual(m.buy("cantaloupe-juice"), { ok: true });
  assert.equal(m.player.health, 75); // +35% of 100
  assert.equal(m.player.coins, 940);

  m.player.health = 40; // 60 missing
  assert.deepEqual(m.buy("snack"), { ok: true });
  assert.equal(m.player.health, 70); // +half of the missing 60
  assert.deepEqual(m.buy("snack"), { ok: true }); // again: +half of 30
  assert.equal(m.player.health, 85);
  m.player.health = 99;
  assert.deepEqual(m.buy("cantaloupe-juice"), { ok: true });
  assert.equal(m.player.health, 100); // never above max
});

// ---- max health and expiry --------------------------------------------------------------------------------------

test("max health items: extra health arrives filled and is taken away again after the wave", () => {
  const m = inShop(1000);
  assert.deepEqual(m.buy("latte"), { ok: true });
  assert.equal(m.player.maxHealth, 125);
  assert.equal(m.player.health, 125); // full health stays full
  assert.deepEqual(m.buy("noodle"), { ok: true });
  assert.equal(m.player.maxHealth, 175);

  m.startNextWave();
  m.player.health = 150; // took some damage during the wave
  clearWave(m);
  assert.equal(m.status, "intermission");
  assert.equal(m.player.maxHealth, PLAYER.maxHealth); // expired
  assert.equal(m.player.health, PLAYER.maxHealth); // capped to the normal maximum
  assert.deepEqual(m.purchased, []);
  assert.deepEqual(m.stats, neutralStats());

  // a wounded player keeps the (lower) current health when the bonus expires
  const w = inShop(1000);
  w.buy("latte");
  w.startNextWave();
  w.player.health = 60;
  clearWave(w);
  assert.equal(w.player.health, 60);
});

test("wave buffs work during the next wave and are gone after it", () => {
  const m = inShop(1000);
  m.buy("affogato");
  m.startNextWave();
  assert.equal(m.status, "playing");
  near(m.stats.coinGain, 1.25);

  // kill one normal zombie during the wave: coins are boosted by 25% (10 → 13 after rounding)
  m.queue = ["normal"];
  m.phase = "active";
  m.zombies.push(createZombie("t", "normal", 0, -8, m.wave, seeded(2)));
  const before = m.player.coins;
  m.fire({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0, z: -1 }, 1000);
  assert.equal(m.player.coins - before, Math.round(ZOMBIE_TYPES.normal.coins * 1.25));
  m.queue = [];
  m.update(WAVE_RULES.dyingSeconds + 0.1, POSE); // corpse gone → wave cleared → buff expires
  assert.equal(m.status, "intermission");
  assert.deepEqual(m.stats, neutralStats());
  assert.deepEqual(m.purchased, []);
});

test("damage-taken item: zombies hit 20% softer", () => {
  const m = inShop(1000);
  m.buy("special-fries");
  m.startNextWave();
  m.queue = [];
  m.phase = "active";
  m.zombies.push(createZombie("t", "tank", 0, -2, m.wave, seeded(2)));
  const events: string[] = [];
  for (let t = 0; t < 4 && events.length === 0; t += 1 / 30) {
    for (const e of m.update(1 / 30, POSE)) if (e.type === "playerHurt") events.push(String(e.amount));
  }
  near(Number(events[0]), ZOMBIE_TYPES.tank.damage * 0.8);
});

// ---- revival -----------------------------------------------------------------------------------------------------

test("revival: one second life, protected for a moment, never repeatable, expires unused", () => {
  const m = inShop(1000);
  assert.deepEqual(m.buy("sixties-wrap"), { ok: true });
  assert.equal(m.revivalReady, true);
  assert.deepEqual(m.buy("sixties-wrap"), { ok: false, reason: "revivalOwned" });

  m.startNextWave();
  m.queue = [];
  m.phase = "active";
  m.player.health = 5;
  const tank = createZombie("tank", "tank", 0, -1.2, m.wave, seeded(3));
  tank.cooldownLeft = 0;
  m.zombies.push(tank);

  let revived = false;
  let t = 0;
  for (; t < 3 && !revived; t += 1 / 30) revived = m.update(1 / 30, POSE).some((e) => e.type === "playerRevived");
  assert.equal(revived, true);
  assert.equal(m.status, "playing");
  assert.equal(m.player.health, Math.round(PLAYER.maxHealth * REVIVAL.healthFraction));
  assert.equal(m.revivalReady, false); // used up

  // protected: the tank keeps swinging but cannot hurt the player during the protected time
  const healthAfter = m.player.health;
  for (let k = 0; k < REVIVAL.invulnerableSeconds - 0.2; k += 1 / 30) m.update(1 / 30, POSE);
  assert.equal(m.player.health, healthAfter);

  // afterwards it can kill again, and this time the game is over (no second revival)
  let died = false;
  for (let k = 0; k < 60 && !died; k += 1 / 30) died = m.update(1 / 30, POSE).some((e) => e.type === "playerDied");
  assert.equal(died, true);
  assert.equal(m.status, "gameover");
});

test("revival: an unused one expires with the wave and cannot be carried over", () => {
  const m = inShop(1000);
  m.buy("sixties-wrap");
  m.startNextWave();
  clearWave(m);
  assert.equal(m.revivalReady, false);
  assert.deepEqual(m.buy("sixties-wrap"), { ok: true }); // can be bought again for the next wave
});

// ---- every wave starts (regression) ------------------------------------------------------------------------------------

test("status reporter: reports every wave clear, not just the first (the bug that stopped the game after wave 2)", () => {
  const seen: string[] = [];
  const r = createStatusReporter((s) => seen.push(s));
  const feed = (...list: GameStatus[]) => list.forEach((s) => r.check(s));

  feed("playing", "playing", "intermission", "intermission", "intermission"); // wave 1 cleared: reported once
  assert.deepEqual(seen, ["intermission"]);
  feed("playing", "playing", "playing", "intermission", "intermission"); // wave 2 cleared: reported AGAIN
  assert.deepEqual(seen, ["intermission", "intermission"]);
  feed("playing", "intermission"); // wave 3
  feed("playing", "gameover", "gameover");
  assert.deepEqual(seen, ["intermission", "intermission", "intermission", "gameover"]);
});

test("waves 1 to 5 all start, spawn their zombies, and end in the shop (an invulnerable bot plays them)", () => {
  const m = new GameManager({ maxAlive: 8, rng: seeded(21) });
  const eye = { x: 0, y: 1.2, z: 0 };
  const seenTypes = new Set<string>();

  for (let wave = 1; wave <= 5; wave++) {
    assert.equal(m.wave, wave);
    assert.equal(m.status, "playing");
    assert.equal(m.phase, "countdown");
    assert.equal(m.remaining, Object.values(waveComposition(wave)).reduce((a, b) => a + b, 0));

    let frames = 0;
    m.invulnerableUntil = Infinity; // the bot is here to test wave flow, not survival
    while (m.status === "playing" && frames < 30 * 240) {
      m.update(1 / 30, POSE);
      for (const z of m.zombies) seenTypes.add(z.kind);
      const target = m.zombies.filter((z) => z.state === "alive").sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
      if (target && frames % 3 === 0) {
        const d = Math.hypot(target.x, target.z);
        m.fire(eye, { x: target.x / d, y: 0, z: target.z / d }, 25);
      }
      frames++;
    }
    assert.equal(m.status, "intermission", `wave ${wave} should end in the shop`);
    assert.ok(m.player.coins > 0);
    m.startNextWave();
  }
  assert.equal(m.wave, 6);
  assert.ok(seenTypes.has("normal") && seenTypes.has("fast") && seenTypes.has("tank"), `saw ${[...seenTypes]}`);
});

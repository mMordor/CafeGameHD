// Pure-logic tests for Zombie Arena (phase 2): arena layout, movement/collision, graphics presets and
// the browser-only save. Rendering (three.js) is not covered here.
import test from "node:test";
import assert from "node:assert/strict";
import { ARENA, PLAYER, resolvePreset, isGraphicsChoice, GRAPHICS_PRESETS } from "../features/zombie-survival/engine/GameConfig";
import { OBSTACLES, boundingRadius, moveVector, resolveMovement } from "../features/zombie-survival/engine/arenaLayout";
import type { Obstacle } from "../features/zombie-survival/engine/arenaLayout";
import { SAVE_KEY, MAX_RUNS, addRun, defaultSave, loadSave, saveSettings } from "../features/zombie-survival/storage/localSave";
import type { RunRecord, StorageLike } from "../features/zombie-survival/storage/localSave";

const R = PLAYER.bodyRadius;

// ---- layout ----------------------------------------------------------------------------------

test("layout: obstacle ids are unique and every obstacle sits fully inside the arena", () => {
  assert.equal(new Set(OBSTACLES.map((o) => o.id)).size, OBSTACLES.length);
  for (const o of OBSTACLES) {
    const reach = Math.hypot(o.x, o.z) + boundingRadius(o);
    assert.ok(reach < ARENA.radius - 1, `${o.id} reaches ${reach.toFixed(1)}`);
  }
});

test("layout: the start area stays clear and obstacles do not overlap each other", () => {
  for (const o of OBSTACLES) {
    assert.ok(Math.hypot(o.x, o.z) - boundingRadius(o) >= ARENA.spawnClearRadius, `${o.id} blocks the start area`);
  }
  for (let i = 0; i < OBSTACLES.length; i++) {
    for (let j = i + 1; j < OBSTACLES.length; j++) {
      const a = OBSTACLES[i];
      const b = OBSTACLES[j];
      const gap = Math.hypot(a.x - b.x, a.z - b.z) - boundingRadius(a) - boundingRadius(b);
      assert.ok(gap > 0.3, `${a.id} and ${b.id} are too close (${gap.toFixed(2)})`);
    }
  }
});

// ---- collision ------------------------------------------------------------------------------

test("resolveMovement: the arena wall holds the player in from every direction", () => {
  for (let deg = 0; deg < 360; deg += 15) {
    const a = (deg * Math.PI) / 180;
    const p = resolveMovement({ x: Math.cos(a) * 80, z: Math.sin(a) * 80 }, R, []);
    assert.ok(Math.hypot(p.x, p.z) <= ARENA.radius - R + 1e-9);
  }
  // inside the limit nothing changes
  assert.deepEqual(resolveMovement({ x: 3, z: -2 }, R, []), { x: 3, z: -2 });
});

test("resolveMovement: a cylinder pushes the body out to exactly radius + body radius", () => {
  const pillar: Obstacle = { id: "p", kind: "cylinder", x: 10, z: 0, radius: 1, h: 4 };
  const p = resolveMovement({ x: 10.3, z: 0.1 }, R, [pillar]);
  assert.ok(Math.abs(Math.hypot(p.x - 10, p.z) - (1 + R)) < 1e-9);
  assert.deepEqual(resolveMovement({ x: 14, z: 0 }, R, [pillar]), { x: 14, z: 0 }); // far away: untouched
  const centre = resolveMovement({ x: 10, z: 0 }, R, [pillar]); // exactly on the centre must not NaN
  assert.ok(Number.isFinite(centre.x) && Number.isFinite(centre.z));
});

test("resolveMovement: a rotated box keeps the body out, including from inside and at the corners", () => {
  const crate: Obstacle = { id: "c", kind: "box", x: 8, z: 3, rotY: 0.6, w: 2.2, d: 2.2, h: 1.4 };
  const inside = (x: number, z: number) => {
    const c = Math.cos(crate.rotY);
    const s = Math.sin(crate.rotY);
    const lx = (x - 8) * c - (z - 3) * s;
    const lz = (x - 8) * s + (z - 3) * c;
    // distance from the body centre to the box, in the box's own axes
    const dx = Math.max(Math.abs(lx) - 1.1, 0);
    const dz = Math.max(Math.abs(lz) - 1.1, 0);
    return Math.hypot(dx, dz);
  };
  for (const start of [{ x: 8, z: 3 }, { x: 8.4, z: 3.2 }, { x: 9.3, z: 4.1 }, { x: 6.9, z: 2.2 }, { x: 8, z: 4.3 }]) {
    const p = resolveMovement(start, R, [crate]);
    assert.ok(inside(p.x, p.z) >= R - 1e-6, `from ${JSON.stringify(start)} → ${JSON.stringify(p)}`);
  }
  assert.deepEqual(resolveMovement({ x: 0, z: 0 }, R, [crate]), { x: 0, z: 0 });
});

test("resolveMovement: the real arena never leaves the body inside any obstacle", () => {
  // walk a grid of points through the real layout; every result must be clear of obstacles and the wall
  for (let x = -29; x <= 29; x += 1.7) {
    for (let z = -29; z <= 29; z += 1.7) {
      const p = resolveMovement({ x, z }, R, OBSTACLES);
      assert.ok(Math.hypot(p.x, p.z) <= ARENA.radius - R + 1e-6);
      for (const o of OBSTACLES) {
        if (o.kind === "cylinder") {
          assert.ok(Math.hypot(p.x - o.x, p.z - o.z) >= o.radius + R - 1e-6, `${o.id} at ${x},${z}`);
        }
      }
    }
  }
});

test("moveVector: forward follows the camera yaw and diagonals are not faster", () => {
  const f0 = moveVector({ forward: 1, right: 0 }, 0);
  assert.ok(Math.abs(f0.x) < 1e-9 && Math.abs(f0.z + 1) < 1e-9); // yaw 0 faces −z
  const f90 = moveVector({ forward: 1, right: 0 }, Math.PI / 2); // turned left: faces −x
  assert.ok(Math.abs(f90.x + 1) < 1e-9 && Math.abs(f90.z) < 1e-9);
  const r0 = moveVector({ forward: 0, right: 1 }, 0);
  assert.ok(Math.abs(r0.x - 1) < 1e-9 && Math.abs(r0.z) < 1e-9);
  const diag = moveVector({ forward: 1, right: 1 }, 0.7);
  assert.ok(Math.abs(Math.hypot(diag.x, diag.z) - 1) < 1e-9);
  assert.deepEqual(moveVector({ forward: 0, right: 0 }, 1), { x: 0, z: 0 });
});

// ---- graphics ---------------------------------------------------------------------------------

test("graphics: auto picks low on touch and high on desktop; every preset is defined", () => {
  assert.equal(resolvePreset("auto", true), "low");
  assert.equal(resolvePreset("auto", false), "high");
  assert.equal(resolvePreset("medium", true), "medium");
  assert.ok(isGraphicsChoice("auto") && isGraphicsChoice("low") && !isGraphicsChoice("ultra") && !isGraphicsChoice(3));
  assert.equal(GRAPHICS_PRESETS.low.shadows, false); // mobile default must not pay for shadows
});

// ---- browser-only save -------------------------------------------------------------------------

const memory = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
const run = (score: number, over: Partial<RunRecord> = {}): RunRecord => ({
  score, wave: 3, kills: 20, coins: 100, durationSec: 240, at: "2026-11-09T10:00:00.000Z", ...over,
});

test("save: defaults when empty, no storage, or corrupt data", () => {
  assert.deepEqual(loadSave(memory()), defaultSave());
  assert.deepEqual(loadSave(null), defaultSave());
  const bad = memory();
  bad.data.set(SAVE_KEY, "{not json");
  assert.deepEqual(loadSave(bad), defaultSave());
  const weird = memory();
  weird.data.set(SAVE_KEY, JSON.stringify({ settings: { graphics: "ultra", sound: "yes" }, runs: "nope" }));
  assert.deepEqual(loadSave(weird), defaultSave());
});

test("save: settings round-trip and ignore invalid values", () => {
  const s = memory();
  saveSettings({ graphics: "low", sound: false }, s);
  assert.deepEqual(loadSave(s).settings, { graphics: "low", sound: false, aimAssist: true });
  saveSettings({ sound: true }, s); // partial patch keeps the other settings
  assert.deepEqual(loadSave(s).settings, { graphics: "low", sound: true, aimAssist: true });
  saveSettings({ aimAssist: false }, s);
  assert.equal(loadSave(s).settings.aimAssist, false);
  assert.equal(loadSave(s).settings.graphics, "low");
});

test("save: keeps only the best runs, flags a new personal best, drops garbage entries", () => {
  const s = memory();
  assert.equal(addRun(run(500), s).isBest, true);
  assert.equal(addRun(run(300), s).isBest, false);
  assert.equal(addRun(run(900), s).isBest, true);
  for (let i = 0; i < 15; i++) addRun(run(100 + i), s);
  const save = loadSave(s);
  assert.equal(save.runs.length, MAX_RUNS);
  assert.equal(save.runs[0].score, 900);
  assert.ok(save.runs.every((r, i, a) => i === 0 || a[i - 1].score >= r.score)); // best first
  // a hand-edited entry with a negative score / bad date is discarded on load
  const dirty = memory();
  dirty.data.set(SAVE_KEY, JSON.stringify({ runs: [run(50), { ...run(60), score: -1 }, { ...run(70), at: "nope" }, null] }));
  assert.deepEqual(loadSave(dirty).runs.map((r) => r.score), [50]);
  // an invalid run is not stored
  assert.equal(addRun({ ...run(10), kills: Number.NaN }, memory()).isBest, false);
});

test("save: a storage that throws (private mode / quota) never breaks the game", () => {
  const broken: StorageLike = {
    getItem: () => { throw new Error("denied"); },
    setItem: () => { throw new Error("quota"); },
  };
  assert.deepEqual(loadSave(broken), defaultSave());
  assert.doesNotThrow(() => saveSettings({ sound: false }, broken));
  assert.doesNotThrow(() => addRun(run(10), broken));
});

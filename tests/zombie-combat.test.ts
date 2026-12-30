// Pure-logic tests for Zombie Arena phase 3: weapon state machine, hit detection, practice targets,
// HUD store and per-frame effects. Rendering and audio are not covered here.
import test from "node:test";
import assert from "node:assert/strict";
import { WEAPON } from "../features/zombie-survival/engine/GameConfig";
import {
  createWeapon, damagePerShot, fireInterval, reloadDuration, reloadProgress, startReload, tryFire, updateWeapon, isReloading,
} from "../features/zombie-survival/engine/WeaponSystem";
import { aimDirection, hitscan, rayHitBox, rayHitCylinder } from "../features/zombie-survival/engine/CombatSystem";
import type { Target } from "../features/zombie-survival/engine/CombatSystem";
import { OBSTACLES } from "../features/zombie-survival/engine/arenaLayout";
import { createHudStore } from "../features/zombie-survival/engine/HudStore";
import { createFx, decayFx } from "../features/zombie-survival/engine/GameFx";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

// ---- weapon -----------------------------------------------------------------------------------

test("weapon: fires, respects the cooldown, and spends the magazine", () => {
  const w = createWeapon();
  assert.equal(w.ammo, WEAPON.magazineSize);
  assert.equal(tryFire(w, 1), "fired");
  assert.equal(w.ammo, WEAPON.magazineSize - 1);
  assert.equal(tryFire(w, 1.01), "cooldown");
  assert.equal(w.ammo, WEAPON.magazineSize - 1); // a refused shot costs nothing
  assert.equal(tryFire(w, 1 + fireInterval(w) + 0.001), "fired");
});

test("weapon: holding the trigger keeps the exact fire rate regardless of frame length", () => {
  for (const fps of [30, 60, 144]) {
    const w = createWeapon();
    w.ammo = 1000; // ignore the magazine for this check
    let shots = 0;
    for (let t = 1; t < 3; t += 1 / fps) if (tryFire(w, t) === "fired") shots++;
    const expected = 2 * WEAPON.shotsPerSecond; // two seconds of fire
    assert.ok(Math.abs(shots - expected) <= 2, `${fps} fps: ${shots} shots`);
  }
});

test("weapon: an empty magazine reports empty until a reload fills it", () => {
  const w = createWeapon();
  let now = 1;
  for (let i = 0; i < WEAPON.magazineSize; i++) {
    assert.equal(tryFire(w, now), "fired");
    now += 1;
  }
  assert.equal(w.ammo, 0);
  assert.equal(tryFire(w, now), "empty");

  assert.equal(startReload(w, now), true);
  assert.equal(isReloading(w), true);
  assert.equal(tryFire(w, now + 0.5), "reloading"); // cannot shoot mid-reload
  assert.equal(startReload(w, now + 0.5), false); // cannot start a second reload
  near(reloadProgress(w, now + WEAPON.reloadSeconds / 2), 0.5);
  assert.equal(updateWeapon(w, now + WEAPON.reloadSeconds - 0.01), false);
  assert.equal(w.ammo, 0);
  assert.equal(updateWeapon(w, now + WEAPON.reloadSeconds), true);
  assert.equal(w.ammo, WEAPON.magazineSize);
  assert.equal(isReloading(w), false);
  assert.equal(reloadProgress(w, now + 10), -1);
  assert.equal(tryFire(w, now + 10), "fired");
});

test("weapon: reloading a full magazine does nothing; a partial one is refilled", () => {
  const w = createWeapon();
  assert.equal(startReload(w, 0), false);
  tryFire(w, 1);
  assert.equal(startReload(w, 2), true);
  updateWeapon(w, 2 + reloadDuration(w));
  assert.equal(w.ammo, WEAPON.magazineSize);
});

test("weapon: modifiers (shop upgrades) change damage, fire rate and reload time", () => {
  const w = createWeapon();
  w.mods = { damageMul: 1.2, fireRateMul: 1.15, reloadTimeMul: 0.8 };
  near(damagePerShot(w), WEAPON.damage * 1.2);
  near(fireInterval(w), 1 / (WEAPON.shotsPerSecond * 1.15));
  near(reloadDuration(w), WEAPON.reloadSeconds * 0.8);
});

// ---- hit detection -----------------------------------------------------------------------------

test("aimDirection: unit length and the camera's yaw/pitch convention", () => {
  const f = aimDirection(0, 0);
  near(f.x, 0); near(f.y, 0); near(f.z, -1);
  const left = aimDirection(Math.PI / 2, 0); // turning left faces −x
  near(left.x, -1); near(left.z, 0, 1e-9);
  const up = aimDirection(0, 0.5);
  assert.ok(up.y > 0);
  for (const [yaw, pitch] of [[0.3, 0.2], [2, -1], [-4, 1.2]]) {
    const d = aimDirection(yaw, pitch);
    near(Math.hypot(d.x, d.y, d.z), 1);
  }
});

test("rayHitCylinder: side hit distance, misses, caps, range limit and facing away", () => {
  const c = { x: 0, z: -10, radius: 0.5, yMin: 0, yMax: 2 };
  const fwd = { x: 0, y: 0, z: -1 };
  near(rayHitCylinder({ x: 0, y: 1, z: 0 }, fwd, c, 60)!, 9.5);
  assert.equal(rayHitCylinder({ x: 0, y: 2.5, z: 0 }, fwd, c, 60), null); // passes above
  assert.equal(rayHitCylinder({ x: 1, y: 1, z: 0 }, fwd, c, 60), null); // passes beside
  assert.equal(rayHitCylinder({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, c, 60), null); // facing away
  assert.equal(rayHitCylinder({ x: 0, y: 1, z: 0 }, fwd, c, 5), null); // out of range
  // from above, aimed at the centre of the top cap (0, 2, −10): lands on the cap, not the side
  const d = { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 };
  const t = rayHitCylinder({ x: 0, y: 12, z: 0 }, d, c, 60);
  assert.ok(t !== null);
  near(t, 10 * Math.SQRT2, 1e-9);
});

test("rayHitBox: front face, a rotated corner, passing over the top, and range", () => {
  const box = { x: 0, z: -5, rotY: 0, w: 2, d: 2, h: 1.4 };
  const fwd = { x: 0, y: 0, z: -1 };
  near(rayHitBox({ x: 0, y: 1, z: 0 }, fwd, box, 60)!, 4);
  assert.equal(rayHitBox({ x: 0, y: 1.7, z: 0 }, fwd, box, 60), null); // eye level is above a 1.4 m crate
  near(rayHitBox({ x: 0, y: 1, z: 0 }, fwd, { ...box, rotY: Math.PI / 4 }, 60)!, 5 - Math.SQRT2, 1e-9); // corner first
  assert.equal(rayHitBox({ x: 0, y: 1, z: 0 }, fwd, box, 3), null);
  assert.equal(rayHitBox({ x: 5, y: 1, z: 0 }, fwd, box, 60), null); // parallel and outside
});

test("hitscan: nearest target wins, cover blocks shots, misses return null", () => {
  const dummy = (id: string, x: number, z: number): Target => ({ id, x, z, radius: 0.45, height: 1.9 });
  const eye = { x: 0, y: 1.7, z: 0 };
  const fwd = { x: 0, y: 0, z: -1 };

  const hit = hitscan(eye, fwd, [dummy("far", 0, -20), dummy("near", 0, -8)], []);
  assert.deepEqual(hit && hit.kind === "target" ? hit.id : null, "near");

  assert.equal(hitscan(eye, fwd, [dummy("aside", 5, -8)], []), null);

  // a tall pillar between the shooter and the dummy absorbs the bullet
  const pillar = [{ id: "p", kind: "cylinder" as const, x: 0, z: -5, radius: 1, h: 4 }];
  const blocked = hitscan(eye, fwd, [dummy("hidden", 0, -12)], pillar);
  assert.equal(blocked?.kind, "world");
  // …but a 1.1 m barrel does not: the bullet passes over it
  const barrel = [{ id: "b", kind: "cylinder" as const, x: 0, z: -5, radius: 0.6, h: 1.1 }];
  assert.equal(hitscan(eye, fwd, [dummy("exposed", 0, -12)], barrel)?.kind, "target");
});

test("cover in the real arena: eye-level shots are stopped by low walls but pass over crates", () => {
  const eye = { x: 0, y: 1.7, z: 0 };
  const dummy = (r: number, deg: number): Target => ({
    id: "d", x: r * Math.cos((deg * Math.PI) / 180), z: r * Math.sin((deg * Math.PI) / 180), radius: 0.45, height: 1.9,
  });
  const along = (r: number, deg: number) => ({ x: Math.cos((deg * Math.PI) / 180), y: 0, z: Math.sin((deg * Math.PI) / 180) });
  // wall-1 stands at (17 m, 65°) and is 1.8 m tall: a dummy right behind it is covered, one in front is not
  assert.equal(hitscan(eye, along(21, 65), [dummy(21, 65)], OBSTACLES)?.kind, "world");
  assert.equal(hitscan(eye, along(14, 65), [dummy(14, 65)], OBSTACLES)?.kind, "target");
  // crate-1 (11 m, 20°) is only 1.4 m tall: a dummy behind it is still hit at eye level
  assert.equal(hitscan(eye, along(20, 20), [dummy(20, 20)], OBSTACLES)?.kind, "target");
});

// ---- hud store and effects ------------------------------------------------------------------------

test("hud store: merges patches, creates a new state object, notifies and unsubscribes", () => {
  const store = createHudStore({ ammo: 30, magazine: 30 });
  const first = store.get();
  let calls = 0;
  const off = store.subscribe(() => calls++);
  store.set({ ammo: 29 });
  assert.equal(store.get().ammo, 29);
  assert.equal(store.get().magazine, 30);
  assert.notEqual(store.get(), first); // useSyncExternalStore needs a fresh snapshot
  assert.equal(calls, 1);
  off();
  store.set({ ammo: 28 });
  assert.equal(calls, 1);
});

test("fx: kicks decay towards zero from either direction (up after a shot, down when hurt)", () => {
  for (const start of [0.012, -0.03]) {
    const fx = createFx();
    fx.cameraKick = start;
    fx.weaponKick = 1;
    let prev = Math.abs(fx.cameraKick);
    for (let i = 0; i < 120; i++) {
      decayFx(fx, 1 / 60);
      assert.ok(Math.abs(fx.cameraKick) <= prev);
      assert.ok(Math.sign(fx.cameraKick) === 0 || Math.sign(fx.cameraKick) === Math.sign(start)); // never overshoots
      prev = Math.abs(fx.cameraKick);
    }
    assert.equal(fx.cameraKick, 0);
    assert.equal(fx.weaponKick, 0);
  }
});

// Phase 6 tests: joystick maths and the aim assist. The assist must help a little and never take over.
import test from "node:test";
import assert from "node:assert/strict";
import { isPortrait, joystickVector, knobOffset } from "../features/zombie-survival/engine/TouchControls";
import { computeAssist } from "../features/zombie-survival/engine/AimAssist";
import { aimDirection } from "../features/zombie-survival/engine/CombatSystem";
import type { Target } from "../features/zombie-survival/engine/CombatSystem";
import { AIM_ASSIST, PLAYER, TOUCH } from "../features/zombie-survival/engine/GameConfig";
import type { Obstacle } from "../features/zombie-survival/engine/arenaLayout";

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const R = TOUCH.joystickRadius;

// ---- joystick ------------------------------------------------------------------------------------------

test("joystick: dead zone reads zero, full push reads magnitude 1, in between rises smoothly", () => {
  assert.deepEqual(joystickVector(0, 0, R, TOUCH.deadZone), { x: 0, y: 0 });
  assert.deepEqual(joystickVector(R * TOUCH.deadZone * 0.9, 0, R, TOUCH.deadZone), { x: 0, y: 0 }); // resting thumb
  const full = joystickVector(R, 0, R, TOUCH.deadZone);
  near(full.x, 1); near(full.y, 0);
  const beyond = joystickVector(0, -R * 3, R, TOUCH.deadZone); // the finger went far past the edge: still 1, not more
  near(beyond.x, 0); near(beyond.y, -1);
  let prev = 0;
  for (let d = 0; d <= R; d += 2) {
    const m = Math.hypot(...Object.values(joystickVector(d, 0, R, TOUCH.deadZone)));
    assert.ok(m >= prev - 1e-12 && m <= 1 + 1e-12);
    prev = m;
  }
  const diag = joystickVector(R, R, R, TOUCH.deadZone);
  near(Math.hypot(diag.x, diag.y), 1); // diagonals are not faster
  near(diag.x, diag.y);
});

test("joystick: knob drawing is clamped to the radius, direction preserved; portrait detection", () => {
  assert.deepEqual(knobOffset(10, -20, R), { x: 10, y: -20 });
  const k = knobOffset(300, 400, R);
  near(Math.hypot(k.x, k.y), R);
  near(k.x / k.y, 300 / 400);
  assert.equal(isPortrait(390, 844), true);
  assert.equal(isPortrait(844, 390), false);
  assert.equal(isPortrait(800, 800), false);
});

// ---- aim assist ------------------------------------------------------------------------------------------

const EYE = { x: 0, y: PLAYER.eyeHeight, z: 0 };
const zombie = (id: string, x: number, z: number): Target => ({ id, x, z, radius: 0.4, height: 1.8 });
const dt = 1 / 60;
const assist = (over: Partial<Parameters<typeof computeAssist>[0]> & { targets: Target[] }) =>
  computeAssist({ origin: EYE, yaw: 0, pitch: 0, lookSpeed: 0, dt, obstacles: [], ...over });

test("assist: nothing to do with no zombies, or none near the crosshair, or when behind the player", () => {
  assert.deepEqual(assist({ targets: [] }), { dYaw: 0, dPitch: 0, targetId: null });
  assert.equal(assist({ targets: [zombie("far-left", -20, -10)] }).targetId, null); // ~63° off to the side
  assert.equal(assist({ targets: [zombie("behind", 0, 10)] }).targetId, null);
  assert.equal(assist({ targets: [zombie("too-far", 0, -200)] }).targetId, null); // beyond weapon range
});

test("assist: nudges towards a zombie slightly off the crosshair, in the right direction", () => {
  // yaw 0 faces −z. A zombie 10 m ahead and 0.8 m to the right (+x) is ~4.6° off.
  const right = assist({ targets: [zombie("r", 0.8, -10)] });
  assert.equal(right.targetId, "r");
  assert.ok(right.dYaw < 0, "turning right means a smaller (negative) yaw");
  const left = assist({ targets: [zombie("l", -0.8, -10)] });
  assert.ok(left.dYaw > 0);
  // the zombie's torso is below eye level: pitch is nudged downwards
  assert.ok(right.dPitch < 0);
});

test("assist: it only ever moves the view a little per frame, and never past the target", () => {
  const cap = AIM_ASSIST.maxPullPerSecond * dt;
  for (const x of [0.2, 0.8, 1.4]) {
    const r = assist({ targets: [zombie("t", x, -10)] });
    assert.ok(Math.abs(r.dYaw) <= cap + 1e-12 && Math.abs(r.dPitch) <= cap + 1e-12);
  }
  // follow it frame by frame: the view converges on the zombie but can never snap onto it in one step
  let yaw = 0;
  let pitch = 0;
  const target = zombie("t", 0.8, -10);
  const wantedYaw = Math.atan2(-0.8, 10);
  let firstStep = 0;
  for (let f = 0; f < 240; f++) {
    const r = computeAssist({ origin: EYE, yaw, pitch, targets: [target], lookSpeed: 0, dt, obstacles: [] });
    if (f === 0) firstStep = Math.abs(r.dYaw);
    yaw += r.dYaw;
    pitch += r.dPitch;
    assert.ok(Math.abs(yaw - wantedYaw) <= Math.abs(wantedYaw) + 1e-9, "never overshoots");
  }
  assert.ok(firstStep < Math.abs(wantedYaw) * 0.2, "one frame closes only a small part of the gap");
  assert.ok(Math.abs(yaw - wantedYaw) < 0.02, "but it does track the zombie in the end");
});

test("assist: backs off completely while the player is swiping, and partly when swiping slowly", () => {
  const t = zombie("t", 0.8, -10);
  const still = assist({ targets: [t], lookSpeed: 0 });
  const slow = assist({ targets: [t], lookSpeed: AIM_ASSIST.lookSpeedOff / 2 });
  const fast = assist({ targets: [t], lookSpeed: AIM_ASSIST.lookSpeedOff });
  assert.ok(Math.abs(slow.dYaw) < Math.abs(still.dYaw) && Math.abs(slow.dYaw) > 0);
  assert.deepEqual(fast, { dYaw: 0, dPitch: 0, targetId: null });
});

test("assist: never helps through cover, and picks the zombie closest to the crosshair", () => {
  const pillar: Obstacle = { id: "p", kind: "cylinder", x: 0.5, z: -5, radius: 1, h: 4 };
  assert.equal(assist({ targets: [zombie("hidden", 0.8, -10)], obstacles: [pillar] }).targetId, null);
  // a 1.1 m barrel does not hide a torso
  const barrel: Obstacle = { id: "b", kind: "cylinder", x: 0.4, z: -5, radius: 0.5, h: 1.1 };
  assert.equal(assist({ targets: [zombie("exposed", 0.8, -10)], obstacles: [barrel] }).targetId, "exposed");

  const both = assist({ targets: [zombie("off", 1.0, -10), zombie("close", -0.2, -10)] });
  assert.equal(both.targetId, "close");
});

test("assist: handles the ±180° wrap of yaw and a degenerate zero-time frame", () => {
  // facing backwards (yaw ≈ π): a zombie straight behind the player (+z) a bit to one side
  const t = zombie("b", 0.8, 10);
  const r = computeAssist({ origin: EYE, yaw: Math.PI - 0.02, pitch: 0, targets: [t], lookSpeed: 0, dt, obstacles: [] });
  assert.equal(r.targetId, "b");
  assert.ok(Math.abs(r.dYaw) <= AIM_ASSIST.maxPullPerSecond * dt + 1e-12);
  assert.ok(Number.isFinite(r.dYaw));
  assert.deepEqual(computeAssist({ origin: EYE, yaw: 0, pitch: 0, targets: [zombie("t", 0.5, -10)], lookSpeed: 0, dt: 0, obstacles: [] }), { dYaw: 0, dPitch: 0, targetId: null });
  void aimDirection;
});

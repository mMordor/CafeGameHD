import test from "node:test";
import assert from "node:assert/strict";
import { arcParamsFor, arcPose, dragToPos, poseTransform, snapTarget, stepSpring } from "../lib/arc";

const p = arcParamsFor(1400, 280); // RTL arch by default
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test("the active card sits at the origin, upright, largest and fully visible", () => {
  const c = arcPose(0, p);
  near(c.x, 0); near(c.y, 0); near(c.rotate, 0);
  assert.equal(c.opacity, 1);
  assert.ok(c.scale > arcPose(1, p).scale && c.scale > arcPose(-1, p).scale);
  assert.ok(c.z > arcPose(1, p).z);
});

test("cards lie on a REAL circle (not a line): x^2 + (R - y)^2 = R^2 for every offset", () => {
  for (const o of [-3, -2.5, -1, -0.3, 0.7, 1, 2, 3.4]) {
    const c = arcPose(o, p);
    near(c.x * c.x + (p.radius - c.y) ** 2, p.radius ** 2, 1e-4 * p.radius ** 2);
  }
});

test("the row curves: the drop grows faster than linearly and three neighbours are not collinear", () => {
  const y = (o: number) => arcPose(o, p).y;
  assert.ok(y(1) > 0 && y(2) > y(1) && y(3) > y(2));
  assert.ok(y(2) - y(1) > y(1) - y(0)); // convex: accelerating drop
  const cross = (a: number, b: number, c: number) => {
    const A = arcPose(a, p), B = arcPose(b, p), C = arcPose(c, p);
    return (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
  };
  assert.ok(Math.abs(cross(-1, 0, 1)) > 1); // a straight row would give ~0
});

test("cards are symmetric around the center and turn tangent to the circle", () => {
  for (const o of [0.5, 1, 2, 3]) {
    const a = arcPose(o, p), b = arcPose(-o, p);
    near(a.x, -b.x, 1e-6); near(a.y, b.y, 1e-6); near(a.rotate, -b.rotate, 1e-9);
    near(Math.abs(a.rotate), o * p.stepDeg, 1e-9); // tilt angle == angle along the circle
  }
});

test("RTL puts the next card on the LEFT and tilts the outer cards outward; LTR mirrors it", () => {
  assert.ok(arcPose(1, p).x < 0 && arcPose(1, p).rotate < 0); // left, leaning left
  assert.ok(arcPose(-1, p).x > 0 && arcPose(-1, p).rotate > 0);
  const ltr = arcParamsFor(1400, 280, { rtl: false });
  assert.ok(arcPose(1, ltr).x > 0 && arcPose(1, ltr).rotate > 0);
});

test("bowl direction flips the curve upside down", () => {
  const bowl = arcParamsFor(1400, 280, { direction: -1 });
  assert.ok(arcPose(2, bowl).y < 0);
  near(arcPose(2, bowl).rotate, -arcPose(2, p).rotate, 1e-9);
});

test("neighbours sit about 0.78 of a card width apart and the radius scales with the viewport", () => {
  near(arcPose(1, p).x * -1, p.radius * Math.sin(p.stepDeg * Math.PI / 180), 1e-9);
  assert.ok(Math.abs(Math.abs(arcPose(1, p).x) - 280 * 0.78) < 3);
  assert.ok(arcParamsFor(1800, 280).radius > arcParamsFor(900, 280).radius);
  assert.equal(arcParamsFor(300, 200).radius, 520); // never tighter than the minimum
  assert.ok(arcParamsFor(360, 200).maxVisible < arcParamsFor(1400, 280).maxVisible); // fewer cards on phones
});

test("far cards fade out and stop receiving pointer events", () => {
  assert.equal(arcPose(p.maxVisible + 1, p).opacity, 0);
  assert.equal(arcPose(p.maxVisible + 1, p).interactive, false);
  assert.equal(arcPose(1, p).interactive, true);
});

test("poseTransform is a valid CSS transform string", () => {
  assert.match(poseTransform(arcPose(1, p)), /^translate3d\(calc\(-50% \+ -?\d+\.\d{2}px\), -?\d+\.\d{2}px, 0\) rotate\(-?\d+\.\d{3}deg\) scale\(\d\.\d{4}\)$/);
});

test("spring: reaches the target without overshoot and settles in under two seconds", () => {
  let s = { pos: 0, vel: 0 };
  let t = 0, max = 0, settled = false;
  while (t < 5 && !settled) {
    const r = stepSpring(s, 3, 1 / 60);
    s = { pos: r.pos, vel: r.vel };
    max = Math.max(max, s.pos);
    settled = r.settled;
    t += 1 / 60;
  }
  assert.ok(settled && t < 2, `settled=${settled} t=${t}`);
  assert.ok(max <= 3.0001, `overshoot to ${max}`);
  assert.equal(s.pos, 3);
});

test("spring: a flick (initial velocity) still ends exactly on the target", () => {
  let s = { pos: 1.2, vel: 6 };
  for (let i = 0; i < 300; i++) {
    const r = stepSpring(s, 2, 1 / 60);
    s = { pos: r.pos, vel: r.vel };
    if (r.settled) break;
  }
  assert.equal(s.pos, 2);
  assert.equal(s.vel, 0);
});

test("drag: in RTL dragging right advances; clamped with a soft rubber band at the ends", () => {
  const sp = 220;
  near(dragToPos(0, 220, sp, true, 6), 1);   // right by one spacing -> next card
  near(dragToPos(2, -220, sp, true, 6), 1);  // left -> previous
  assert.ok(dragToPos(0, 220, sp, false, 6) < 0); // LTR: dragging right goes backwards (past the first card)
  assert.ok(dragToPos(0, -2000, sp, true, 6) >= -0.4 && dragToPos(0, -2000, sp, true, 6) < 0); // before the first
  assert.ok(dragToPos(5, 2000, sp, true, 6) <= 5.4 && dragToPos(5, 2000, sp, true, 6) > 5);     // after the last
});

test("snap: nearest card, a flick travels further, and the result stays inside the list", () => {
  assert.equal(snapTarget(1.4, 0, 6), 1);
  assert.equal(snapTarget(1.6, 0, 6), 2);
  assert.equal(snapTarget(1.3, 4, 6), 2);   // flicked forward
  assert.equal(snapTarget(1.7, -4, 6), 1);  // flicked back
  assert.equal(snapTarget(-0.3, -9, 6), 0);
  assert.equal(snapTarget(5.3, 9, 6), 5);
});

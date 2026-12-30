// Geometry and physics for the About page's curved card carousel. Pure functions (no DOM), so they
// are unit-tested. Cards sit on a real circle of radius R: a card `offset` steps away from the center
// is placed at angle = offset * step, turned by that same angle (tangent to the circle).
export type ArcParams = {
  radius: number; // px
  stepDeg: number; // angle between neighbouring cards
  spacing: number; // horizontal distance between neighbours near the center (px)
  rtl: boolean; // true: the "next" card sits on the LEFT of the active one
  direction: 1 | -1; // 1 = arch (edges drop, like a rainbow), -1 = bowl (edges rise)
  maxVisible: number; // cards farther than this (in steps) fade out
};

export type CardPose = {
  x: number;
  y: number;
  rotate: number; // degrees
  scale: number;
  opacity: number;
  z: number;
  interactive: boolean;
};

const RAD = Math.PI / 180;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function arcParamsFor(
  viewWidth: number,
  cardWidth: number,
  opts: { rtl?: boolean; direction?: 1 | -1 } = {}
): ArcParams {
  const spacing = cardWidth * 0.78;
  const radius = Math.max(520, viewWidth * 1.2);
  return {
    radius,
    spacing,
    stepDeg: spacing / radius / RAD,
    rtl: opts.rtl ?? true,
    direction: opts.direction ?? 1,
    maxVisible: viewWidth < 700 ? 1.7 : 2.7,
  };
}

// `offset` is fractional while dragging or animating (card index minus the current position).
export function arcPose(offset: number, p: ArcParams): CardPose {
  const a = offset * p.stepDeg * RAD;
  const side = p.rtl ? -1 : 1;
  const abs = Math.abs(offset);
  return {
    x: side * p.radius * Math.sin(a),
    y: p.direction * p.radius * (1 - Math.cos(a)),
    rotate: side * p.direction * (a / RAD),
    scale: 1.06 - 0.16 * Math.min(abs, 1) - 0.06 * clamp(abs - 1, 0, 1), // the active card is the biggest
    opacity: clamp(p.maxVisible + 0.7 - abs, 0, 1),
    z: Math.round(100 - abs * 10),
    interactive: abs < p.maxVisible + 0.4,
  };
}

// Cards are absolutely positioned with left:50%, so x is applied relative to their own center.
export const poseTransform = (p: CardPose): string =>
  `translate3d(calc(-50% + ${p.x.toFixed(2)}px), ${p.y.toFixed(2)}px, 0) rotate(${p.rotate.toFixed(3)}deg) scale(${p.scale.toFixed(4)})`;

// Critically damped spring (units: cards, cards/second). No overshoot when starting from rest.
export function stepSpring(
  s: { pos: number; vel: number },
  target: number,
  dt: number,
  stiffness = 170,
  damping = 26
): { pos: number; vel: number; settled: boolean } {
  let { pos, vel } = s;
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    vel += (stiffness * (target - pos) - damping * vel) * h;
    pos += vel * h;
  }
  const settled = Math.abs(target - pos) < 0.0008 && Math.abs(vel) < 0.002;
  return { pos: settled ? target : pos, vel: settled ? 0 : vel, settled };
}

// Finger/mouse movement -> carousel position, with a soft rubber band past the first/last card.
export function dragToPos(startPos: number, dx: number, spacing: number, rtl: boolean, count: number): number {
  const raw = startPos + ((rtl ? 1 : -1) * dx) / spacing;
  const max = count - 1;
  if (raw < 0) return -Math.min(0.4, -raw * 0.35);
  if (raw > max) return max + Math.min(0.4, (raw - max) * 0.35);
  return raw;
}

// Where a released drag should settle (a quick flick can travel further than the drag itself).
export const snapTarget = (pos: number, vel: number, count: number, lookahead = 0.18): number =>
  clamp(Math.round(pos + vel * lookahead), 0, count - 1);

// 1 when a card is exactly in the center, 0 once it is a full step away (smooth in between).
// The About page uses it to cross-fade a card from its small image to its big image.
export const focus = (offset: number): number => {
  const t = clamp(1 - Math.abs(offset), 0, 1);
  return t * t * (3 - 2 * t);
};

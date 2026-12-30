// Maths for the on-screen joystick. Pure: the React component only reports finger positions.
export type Stick = { x: number; y: number }; // each −1..1; screen coordinates (y grows downwards)

// Turns the finger's offset from where it first touched down into a stick position. Inside the dead zone the
// stick reads zero; beyond it the magnitude rises smoothly from 0 to 1 at `radius` and stays at 1 further out
// (the knob is clamped), so the player can always reach full speed and always stop by lifting or re-centring.
export function joystickVector(dx: number, dy: number, radius: number, deadZone: number): Stick {
  const dist = Math.hypot(dx, dy);
  const dead = radius * deadZone;
  if (dist <= dead || dist < 1e-9) return { x: 0, y: 0 };
  const mag = Math.min(1, (dist - dead) / Math.max(1e-9, radius - dead));
  return { x: (dx / dist) * mag, y: (dy / dist) * mag };
}

// Where to draw the knob: the finger position clamped to the joystick's radius.
export function knobOffset(dx: number, dy: number, radius: number): Stick {
  const dist = Math.hypot(dx, dy);
  if (dist <= radius || dist < 1e-9) return { x: dx, y: dy };
  return { x: (dx / dist) * radius, y: (dy / dist) * radius };
}

export const isPortrait = (width: number, height: number): boolean => height > width;

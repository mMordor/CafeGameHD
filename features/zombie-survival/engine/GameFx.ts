// Mutable per-frame data shared between the 3D parts (camera rig, weapon model, combat) through a
// ref, so nothing here ever triggers a React render. The UI only sees HudStore.
// What the touch controls (and the aim assist) feed into the game. Written by event handlers, consumed per frame.
export type TouchInput = {
  moveForward: number; // −1..1 from the joystick (forward = +1)
  moveRight: number; // −1..1
  lookDx: number; // pixels dragged since the last frame (consumed by the camera rig)
  lookDy: number;
  fire: boolean; // fire button held
  reload: boolean; // reload tapped (consumed by the combat controller)
  assistYaw: number; // radians the aim assist wants added to the view this frame (consumed by the rig)
  assistPitch: number;
  lookSpeed: number; // smoothed speed of the player's own look input, rad/s (the assist backs off when it is high)
};

export type GameFx = {
  pose: { x: number; z: number; yaw: number; pitch: number }; // written by the camera rig
  gameTime: number; // seconds of actual play; frozen while paused
  cameraKick: number; // radians added to the pitch (up after a shot, down when hurt); decays quickly
  weaponKick: number; // 0..1 recoil of the weapon model
  flashUntil: number; // game time until which the muzzle flash is visible
  reloadProgress: number; // 0..1 while reloading, −1 otherwise
  speedMul: number; // movement speed multiplier from shop items (written by the combat controller)
  input: TouchInput;
};

export const createFx = (): GameFx => ({
  pose: { x: 0, z: 0, yaw: 0, pitch: 0 },
  gameTime: 0,
  cameraKick: 0,
  weaponKick: 0,
  flashUntil: 0,
  reloadProgress: -1,
  speedMul: 1,
  input: { moveForward: 0, moveRight: 0, lookDx: 0, lookDy: 0, fire: false, reload: false, assistYaw: 0, assistPitch: 0, lookSpeed: 0 },
});

export function decayFx(fx: GameFx, dt: number): void {
  fx.cameraKick *= Math.exp(-dt * 16);
  fx.weaponKick *= Math.exp(-dt * 14);
  if (Math.abs(fx.cameraKick) < 1e-5) fx.cameraKick = 0;
  if (fx.weaponKick < 1e-3) fx.weaponKick = 0;
}

// Central, rendering-free configuration for "Zombie Arena". Plain data only: tuning the game means
// editing this file, never the scene or UI code.

export const GAME_NAME = "Zombie Arena";
export const GAME_NAME_FA = "زامبی کشی";
export const GAME_ROUTE = "/games/zombie-survival";

export const ARENA = {
  radius: 30, // playable circle (world units ≈ metres)
  wallHeight: 4,
  spawnClearRadius: 5, // no obstacle may block the player's start area
} as const;

// Touch controls (phones/tablets). Pixel sizes are CSS pixels.
export const TOUCH = {
  joystickRadius: 56, // how far the knob can travel from where the thumb touched down
  deadZone: 0.14, // share of the radius that is ignored, so a resting thumb does not drift the player
  lookSensitivity: 0.0042, // radians per pixel dragged on the right half of the screen
  maxLookPerFrame: 0.35, // radians; one huge jump (a dropped frame) cannot spin the view
} as const;

// Optional aim assist for touch: while the fire button is held, the view is nudged a little towards the zombie
// nearest to the crosshair. It is deliberately weak and yields to the player: it never fires for them, never works
// through cover, only considers zombies already close to the crosshair, moves the view slowly, and switches itself
// off while the player is actively swiping.
export const AIM_ASSIST = {
  maxAngle: (7 * Math.PI) / 180, // only zombies within this angle of the crosshair (plus their own width) are considered
  pullPerSecond: 3.5, // share of the remaining angle closed per second
  maxPullPerSecond: 0.8, // radians per second: the hard ceiling on how fast the view can be moved for the player
  lookSpeedOff: 1.8, // radians per second of the player's own swipe at which the assist is fully off
  aimHeight: 1.1, // height at which it aims on a zombie (torso), metres
} as const;

// Scene look. Light intensities are physically based (three r155+), so they need to be much higher than
// the old "legacy" values; raise them if the arena feels dark, lower them if it looks washed out.
export const LIGHTING = {
  background: "#3c475f", // sky colour; the fog fades to the same colour
  hemisphereSky: "#dfe6ff",
  hemisphereGround: "#6b5d52",
  hemisphereIntensity: 2.2,
  ambientIntensity: 0.6,
  sunColor: "#fff1d6",
  sunIntensity: 3.2,
  ground: "#586070",
  wall: "#5a4f58",
  weaponAmbient: 1.6, // the first-person weapon has its own lights (it is drawn in a separate pass)
  weaponHemisphere: 1.4,
} as const;

// The first-person weapon model (public/models/zombie-arena/gun.glb, CC BY 4.0 — see CREDITS.txt).
// The file is a rifle whose muzzle points to −x and whose stock is at +x; the code rotates it to face
// forward and scales its longest side to `lengthMeters`. If the file fails to load, a built-in simple
// model is drawn instead.
export const GUN_MODEL = {
  url: "/models/zombie-arena/gun.glb",
  lengthMeters: 0.62,
  muzzleY: 0.05, // height of the barrel above the model's centre, in metres (for the muzzle flash)
  offset: [0.17, -0.18, -0.46] as const, // camera-space position of the model's centre
  credit: { title: "3d lowpoly gun", author: "sadafazmat600", licenseName: "CC BY 4.0",
    sourceUrl: "https://sketchfab.com/3d-models/3d-lowpoly-gun-7b1fb8193b0646899eb90b667c0d8c5f",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/" },
} as const;

export const PLAYER = {
  maxHealth: 100,
  eyeHeight: 1.7,
  bodyRadius: 0.45, // collision circle against walls and obstacles
  walkSpeed: 5.5, // units per second
  lookSensitivity: 0.0022, // radians per pixel of mouse movement
  maxPitch: 1.45, // radians; just short of looking straight up/down
  maxFrameDelta: 0.05, // seconds; a long frame (tab switch) must not teleport the player
} as const;

// ---------------------------------------------------------------------------
// Weapon (one firearm in this version; every number here is meant to be tuned after playtesting)
// ---------------------------------------------------------------------------
export const WEAPON = {
  nameFa: "تفنگ",
  damage: 25, // per bullet
  magazineSize: 30, // reserve ammo is unlimited: a reload always refills the magazine
  reloadSeconds: 1.8,
  shotsPerSecond: 8, // full-auto while the button is held
  range: 60, // hit-scan distance
  cameraKick: 0.012, // radians of upward camera kick per shot (kept tiny: no screen shake)
  muzzleFlashSeconds: 0.05,
} as const;

// ---------------------------------------------------------------------------
// Graphics presets (the mobile-friendly defaults are the whole point of having them)
// ---------------------------------------------------------------------------
export type GraphicsPreset = "low" | "medium" | "high";
export type GraphicsChoice = GraphicsPreset | "auto";

export type PresetSettings = {
  dpr: [number, number]; // min/max device pixel ratio the canvas may use
  shadows: boolean;
  shadowMapSize: number;
  antialias: boolean;
  fogFar: number; // shorter fog = fewer pixels shaded far away
  maxZombies: number; // zombies alive at once (the rest of a wave waits in the queue)
  zombieModels: boolean; // true = the 3D zombie models (~2 MB download); false = the built-in simple zombie
};

export const GRAPHICS_PRESETS: Record<GraphicsPreset, PresetSettings> = {
  low: { dpr: [0.75, 1], shadows: false, shadowMapSize: 512, antialias: false, fogFar: 45, maxZombies: 8, zombieModels: false },
  medium: { dpr: [1, 1.5], shadows: true, shadowMapSize: 1024, antialias: false, fogFar: 55, maxZombies: 12, zombieModels: true },
  high: { dpr: [1, 2], shadows: true, shadowMapSize: 2048, antialias: true, fogFar: 65, maxZombies: 16, zombieModels: true },
};

export const GRAPHICS_LABELS_FA: Record<GraphicsChoice, string> = {
  auto: "خودکار",
  low: "کم",
  medium: "متوسط",
  high: "زیاد",
};

// "auto" picks low quality on touch devices and high on desktop.
export function resolvePreset(choice: GraphicsChoice, isTouch: boolean): GraphicsPreset {
  if (choice !== "auto") return choice;
  return isTouch ? "low" : "high";
}

export function isGraphicsChoice(v: unknown): v is GraphicsChoice {
  return v === "auto" || v === "low" || v === "medium" || v === "high";
}

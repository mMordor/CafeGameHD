// Zombie types and wave rules. Plain data: balance the game by editing numbers here.
import { ARENA } from "./GameConfig";

export type ZombieKind = "normal" | "fast" | "tank";

export type ZombieType = {
  nameFa: string;
  health: number;
  speed: number; // units per second
  damage: number; // per hit
  attackRange: number; // how far beyond the two bodies touching it can still hit
  attackCooldown: number; // seconds between hits
  score: number;
  coins: number;
  radius: number; // collision / hit-detection circle
  height: number;
};

// The player's rifle does 25 damage: a normal zombie takes 3 shots, a fast one 2, a tank 9.
export const ZOMBIE_TYPES: Record<ZombieKind, ZombieType> = {
  normal: { nameFa: "زامبی معمولی", health: 60, speed: 2.2, damage: 10, attackRange: 0.55, attackCooldown: 1.0, score: 100, coins: 10, radius: 0.4, height: 1.8 },
  fast: { nameFa: "زامبی تند", health: 35, speed: 4.0, damage: 6, attackRange: 0.5, attackCooldown: 0.7, score: 150, coins: 15, radius: 0.35, height: 1.7 },
  tank: { nameFa: "زامبی غول‌پیکر", health: 220, speed: 1.5, damage: 25, attackRange: 0.7, attackCooldown: 1.6, score: 400, coins: 40, radius: 0.6, height: 2.3 },
};

export const WAVE_RULES = {
  countdownSeconds: 3, // "get ready" before each wave

  // How many of each kind a wave contains (wave 1 = 4 normal; fast zombies join at wave 2, tanks at wave 4).
  baseNormal: 4,
  normalPerWave: 2.5,
  fastFromWave: 2,
  fastPerWave: 1.5,
  tankFromWave: 4,
  tankEveryWaves: 2,

  // Later waves hit harder and move faster (speed is capped so fast zombies never outrun the player).
  healthPerWave: 0.08,
  speedPerWave: 0.03,
  maxSpeedMul: 1.3,

  // Zombies enter one at a time; the gap shrinks as waves go on.
  spawnIntervalStart: 1.4,
  spawnIntervalMin: 0.5,
  spawnIntervalDropPerWave: 0.08,
  spawnRingRadius: ARENA.radius - 2,
  minSpawnDistance: 14, // never spawn right next to the player

  // Reward for clearing a wave.
  clearBonusCoins: 25,
  clearBonusCoinsPerWave: 10,
  clearBonusScorePerWave: 100,

  dyingSeconds: 0.7, // how long a killed zombie stays (falling over) before it is removed
  extraSlots: 10, // dying zombies kept on top of the alive cap
} as const;

// ---------------------------------------------------------------------------------------------------------------
// 3D zombie models, used on the Medium and High graphics presets (Low keeps the built-in simple zombie, which costs
// less and downloads nothing). Each file is scaled at load time so its height matches the zombie type's hit box.
// `yaw` turns a model whose front is not +z (the direction the game treats as forward): if a model walks backwards or
// sideways, change its yaw here (Math.PI = turn around, ±Math.PI / 2 = quarter turn).
// ---------------------------------------------------------------------------------------------------------------
export type ZombieModelCredit = { title: string; author: string; licenseName: string; sourceUrl?: string; licenseUrl?: string; changesFa?: string };

export type ZombieModelDef = {
  id: string;
  url: string;
  yaw: number;
  clips?: { move: string; attack: string }; // names of the animation clips in the file (a model without clips is moved as a whole)
  clipSpeed?: number; // the walking speed (m/s) at which the move clip plays at normal speed; faster zombies play it faster
  credit: ZombieModelCredit | null; // null = the file carries no author/licence information (see CREDITS.txt)
};

const CC_BY = { licenseName: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0/" };
const DIR = "/models/zombie-arena/zombies";

export const ZOMBIE_MODELS: Readonly<Record<string, ZombieModelDef>> = {
  quaternius: {
    id: "quaternius", url: `${DIR}/quaternius-zombie.glb`, yaw: 0,
    clips: { move: "Zombie|ZombieWalk", attack: "Zombie|ZombieBite" }, clipSpeed: 1.2,
    credit: { title: "Animated Zombie", author: "Quaternius", licenseName: "CC0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", sourceUrl: "https://quaternius.com" },
  },
  // The next three files had no animation. tools/rig-zombies/rig_zombies.py gave them a skeleton and the Walk/Attack clips.
  halloween: { id: "halloween", url: `${DIR}/halloween-zombie.glb`, yaw: 0, clips: { move: "Walk", attack: "Attack" }, clipSpeed: 2.2, credit: null },
  mad: {
    id: "mad", url: `${DIR}/mad-zombie.glb`, yaw: 0, clips: { move: "Walk", attack: "Attack" }, clipSpeed: 2.2,
    credit: { title: "Mad Zombie!", author: "MadGamesmith", ...CC_BY, changesFa: "اسکلت و انیمیشن اضافه شد", sourceUrl: "https://sketchfab.com/3d-models/mad-zombie-3ae800207d764fcebb16db191ca35eca" },
  },
  troll: {
    id: "troll", url: `${DIR}/troll.glb`, yaw: 0, clips: { move: "Walk", attack: "Attack" }, clipSpeed: 2.2,
    credit: { title: "Troll Character Example", author: "fwdaveb", ...CC_BY, changesFa: "اسکلت و انیمیشن اضافه شد", sourceUrl: "https://sketchfab.com/3d-models/troll-character-example-72e1822d95d345dc9dff17283539f047" },
  },
};

// Which models a zombie type can wear; a zombie picks one by its number, so a wave mixes them.
export const ZOMBIE_VISUALS: Readonly<Record<ZombieKind, readonly string[]>> = {
  normal: ["quaternius", "halloween"],
  fast: ["mad"],
  tank: ["troll"],
};

export function modelFor(kind: ZombieKind, variant: number): ZombieModelDef {
  const ids = ZOMBIE_VISUALS[kind];
  return ZOMBIE_MODELS[ids[Math.abs(variant) % ids.length]];
}

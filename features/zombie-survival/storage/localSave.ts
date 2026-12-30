// Everything the game remembers lives in THIS browser's localStorage — nothing is sent to the
// server and there is no database table. Clearing site data (or switching browser/device) starts
// fresh. Reads are defensive: a missing, corrupt or hand-edited entry never breaks the game.
import { isGraphicsChoice, type GraphicsChoice } from "../engine/GameConfig";

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

export type GameSettings = { graphics: GraphicsChoice; sound: boolean; aimAssist: boolean };
export type RunRecord = {
  score: number;
  wave: number;
  kills: number;
  coins: number;
  durationSec: number;
  at: string; // ISO timestamp
};
export type SaveData = { version: 1; settings: GameSettings; runs: RunRecord[] }; // runs: best first

export const SAVE_KEY = "zombie-arena:save:v1";
export const MAX_RUNS = 10;

export const defaultSave = (): SaveData => ({
  version: 1,
  settings: { graphics: "auto", sound: true, aimAssist: true },
  runs: [],
});

// localStorage can throw just by being touched (Safari private mode, blocked cookies): treat as absent.
export function browserStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

const num = (v: unknown, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : null;

function cleanRun(v: unknown): RunRecord | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const score = num(r.score, 1e9);
  const wave = num(r.wave, 9999);
  const kills = num(r.kills, 1e6);
  const coins = num(r.coins, 1e9);
  const durationSec = num(r.durationSec, 1e7);
  const at = typeof r.at === "string" && !Number.isNaN(Date.parse(r.at)) ? r.at : null;
  if (score === null || wave === null || kills === null || coins === null || durationSec === null || !at) return null;
  return { score, wave, kills, coins, durationSec, at };
}

export function loadSave(storage: StorageLike | null = browserStorage()): SaveData {
  const out = defaultSave();
  if (!storage) return out;
  try {
    const raw = storage.getItem(SAVE_KEY);
    if (!raw) return out;
    const data = JSON.parse(raw) as { settings?: Record<string, unknown>; runs?: unknown };
    if (data.settings && isGraphicsChoice(data.settings.graphics)) out.settings.graphics = data.settings.graphics;
    if (data.settings && typeof data.settings.sound === "boolean") out.settings.sound = data.settings.sound;
    if (data.settings && typeof data.settings.aimAssist === "boolean") out.settings.aimAssist = data.settings.aimAssist;
    if (Array.isArray(data.runs)) {
      out.runs = data.runs
        .map(cleanRun)
        .filter((r): r is RunRecord => r !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_RUNS);
    }
  } catch {
    return defaultSave();
  }
  return out;
}

function write(save: SaveData, storage: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false; // quota exceeded / blocked: the game just does not remember this time
  }
}

export function saveSettings(patch: Partial<GameSettings>, storage: StorageLike | null = browserStorage()): SaveData {
  const save = loadSave(storage);
  save.settings = { ...save.settings, ...patch };
  write(save, storage);
  return save;
}

// Adds a finished run, keeping only the MAX_RUNS best. Returns the updated save and whether this run
// is the new personal best.
export function addRun(
  run: RunRecord,
  storage: StorageLike | null = browserStorage()
): { save: SaveData; isBest: boolean } {
  const save = loadSave(storage);
  const clean = cleanRun(run);
  if (!clean) return { save, isBest: false };
  const isBest = save.runs.length === 0 || clean.score > save.runs[0].score;
  save.runs = [...save.runs, clean].sort((a, b) => b.score - a.score).slice(0, MAX_RUNS);
  write(save, storage);
  return { save, isBest };
}

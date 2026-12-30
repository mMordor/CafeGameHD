// Weapon state machine: magazine, fire rate, reload. Pure (no three.js, no React, no clock): the
// caller passes the current game time in seconds, which only advances while the game is playing, so
// a reload cannot finish while the game is paused.
import { WEAPON } from "./GameConfig";

// Multipliers the shop upgrades will set in phase 5 (1 = unchanged).
export type WeaponModifiers = { damageMul: number; fireRateMul: number; reloadTimeMul: number };

export type WeaponState = {
  ammo: number;
  reload: { startedAt: number; endsAt: number } | null;
  nextShotAt: number;
  mods: WeaponModifiers;
};

export const defaultMods = (): WeaponModifiers => ({ damageMul: 1, fireRateMul: 1, reloadTimeMul: 1 });

export function createWeapon(): WeaponState {
  return { ammo: WEAPON.magazineSize, reload: null, nextShotAt: 0, mods: defaultMods() };
}

export const isReloading = (w: WeaponState): boolean => w.reload !== null;
export const damagePerShot = (w: WeaponState): number => WEAPON.damage * w.mods.damageMul;
export const fireInterval = (w: WeaponState): number => 1 / (WEAPON.shotsPerSecond * w.mods.fireRateMul);
export const reloadDuration = (w: WeaponState): number => WEAPON.reloadSeconds * w.mods.reloadTimeMul;

export type FireResult = "fired" | "cooldown" | "reloading" | "empty";

// Spends one bullet when the weapon is ready. "empty" means the magazine is dry and no reload is
// running: the caller decides what to do (the game starts a reload automatically).
export function tryFire(w: WeaponState, now: number): FireResult {
  if (w.reload) return "reloading";
  if (w.ammo <= 0) return "empty";
  if (now < w.nextShotAt) return "cooldown";
  w.ammo -= 1;
  const interval = fireInterval(w);
  // While the button is held, keep the exact rate instead of drifting by frame length.
  w.nextShotAt = now - w.nextShotAt > interval ? now + interval : w.nextShotAt + interval;
  return "fired";
}

export function startReload(w: WeaponState, now: number): boolean {
  if (w.reload || w.ammo >= WEAPON.magazineSize) return false;
  w.reload = { startedAt: now, endsAt: now + reloadDuration(w) };
  return true;
}

// Call every frame. Returns true on the frame the reload completes (magazine refilled).
export function updateWeapon(w: WeaponState, now: number): boolean {
  if (w.reload && now >= w.reload.endsAt) {
    w.reload = null;
    w.ammo = WEAPON.magazineSize;
    return true;
  }
  return false;
}

// 0..1 while reloading, -1 otherwise (used for the reload animation).
export function reloadProgress(w: WeaponState, now: number): number {
  if (!w.reload) return -1;
  const span = w.reload.endsAt - w.reload.startedAt;
  return span <= 0 ? 1 : Math.min(1, Math.max(0, (now - w.reload.startedAt) / span));
}

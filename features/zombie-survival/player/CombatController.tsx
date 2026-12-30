"use client";

import { useEffect, useMemo, useRef } from "react";
import type { MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { PLAYER, WEAPON } from "../engine/GameConfig";
import type { GameFx } from "../engine/GameFx";
import { decayFx } from "../engine/GameFx";
import type { HudStore } from "../engine/HudStore";
import type { GameEvent, GameManager } from "../engine/GameManager";
import type { GameMode } from "./FirstPersonRig";
import { aimDirection } from "../engine/CombatSystem";
import { isAlive } from "../engine/ZombieAI";
import { computeAssist } from "../engine/AimAssist";
import { createStatusReporter } from "../engine/StatusReporter";
import { createWeapon, damagePerShot, reloadProgress, startReload, tryFire, updateWeapon } from "../engine/WeaponSystem";
import type { WeaponState } from "../engine/WeaponSystem";
import type { Sfx } from "../audio/Sfx";

type Props = {
  modeRef: MutableRefObject<GameMode>;
  fx: GameFx;
  hud: HudStore;
  manager: GameManager;
  sfx: Sfx;
  onStatus: (status: "intermission" | "gameover") => void; // the wave was cleared / the player died
  aimAssist: boolean; // touch aim assist (off on desktop and when the player turned it off)
};

// Runs the game every frame: input → weapon → bullets → zombies and waves → effects. It renders nothing; all per-frame
// data lives in refs, fx and the manager, and React only hears about events through the HUD store and onStatus.
export default function CombatController({ modeRef, fx, hud, manager, sfx, onStatus, aimAssist }: Props) {
  const weapon = useRef<WeaponState>(createWeapon());
  const input = useRef({ firing: false, reloadRequested: false });
  // always calls the latest onStatus; the reporter itself re-arms whenever the game is "playing" again
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const reporter = useMemo(() => createStatusReporter((status) => onStatusRef.current(status)), []);

  useEffect(() => {
    const inp = input.current;
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0 && modeRef.current === "playing" && document.pointerLockElement) inp.firing = true;
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) inp.firing = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "KeyR" && !e.repeat && modeRef.current === "playing") inp.reloadRequested = true;
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("mouseup", onMouseUp);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modeRef]);

  // Sound and camera feedback for what the game reports. (Hits are handled where the bullet is fired.)
  function react(events: GameEvent[]) {
    for (const e of events) {
      if (e.type === "playerHurt") {
        sfx.hurt();
        fx.cameraKick -= 0.03; // a small dip of the view; decays in a fraction of a second
        hud.set({ damageTick: hud.get().damageTick + 1 });
      } else if (e.type === "playerRevived") sfx.revive();
      else if (e.type === "zombieKilled") sfx.zombieDie();
      else if (e.type === "waveStarted") sfx.waveStart();
      else if (e.type === "zombieSpawned") sfx.groan();
      else if (e.type === "playerDied") sfx.gameOver();
      else if (e.type === "waveCleared") sfx.waveClear();
    }
  }

  // Copies the numbers the HUD shows, only when one of them actually changed (no objects are created otherwise).
  function syncHud() {
    const p = manager.player;
    const cur = hud.get();
    const health = Math.ceil(p.health);
    const remaining = manager.remaining;
    const countdown = manager.phase === "countdown" ? Math.ceil(manager.countdown) : 0;
    if (
      cur.health === health && cur.maxHealth === p.maxHealth && cur.score === p.score && cur.coins === p.coins &&
      cur.wave === manager.wave && cur.remaining === remaining && cur.countdown === countdown
    ) return;
    hud.set({ health, maxHealth: p.maxHealth, score: p.score, coins: p.coins, wave: manager.wave, remaining, countdown });
  }

  useFrame((_, delta) => {
    const dt = Math.min(delta, PLAYER.maxFrameDelta);
    const playing = modeRef.current === "playing";
    if (playing) fx.gameTime += dt; // game time freezes while paused, so reloads and zombies pause too
    const now = fx.gameTime;
    decayFx(fx, dt);

    const w = weapon.current;
    const inp = input.current;
    // shop upgrades flow into the weapon and the player's speed
    const stats = manager.stats;
    w.mods.damageMul = stats.damage;
    w.mods.fireRateMul = stats.fireRate;
    w.mods.reloadTimeMul = stats.reloadTime;
    fx.speedMul = stats.moveSpeed;
    const touch = fx.input;
    if (!playing) {
      inp.firing = false;
      inp.reloadRequested = false;
      touch.fire = false;
      touch.reload = false;
      return;
    }
    if (touch.reload) {
      touch.reload = false;
      inp.reloadRequested = true;
    }

    if (updateWeapon(w, now)) {
      hud.set({ ammo: w.ammo, reloading: false });
      sfx.reloadEnd();
    }

    if (inp.reloadRequested) {
      inp.reloadRequested = false;
      if (startReload(w, now)) {
        hud.set({ reloading: true });
        sfx.reloadStart();
      }
    }

    // Aim assist (touch only): while the fire button is held, a weak nudge towards the zombie nearest the crosshair.
    // The player still aims, chooses the target and fires; see AIM_ASSIST for how little it does.
    if (aimAssist && touch.fire) {
      const nudge = computeAssist({
        origin: { x: fx.pose.x, y: PLAYER.eyeHeight, z: fx.pose.z },
        yaw: fx.pose.yaw,
        pitch: fx.pose.pitch,
        targets: manager.zombies.filter(isAlive),
        lookSpeed: touch.lookSpeed,
        dt,
      });
      touch.assistYaw += nudge.dYaw;
      touch.assistPitch += nudge.dPitch;
    }

    if (inp.firing || touch.fire) {
      const result = tryFire(w, now);
      if (result === "fired") {
        // the bullet leaves the eye along the aim direction (camera kick is cosmetic and not part of it)
        const origin = { x: fx.pose.x, y: PLAYER.eyeHeight, z: fx.pose.z };
        const dir = aimDirection(fx.pose.yaw, fx.pose.pitch);
        const shot = manager.fire(origin, dir, damagePerShot(w));

        fx.cameraKick += WEAPON.cameraKick;
        fx.weaponKick = 1;
        fx.flashUntil = now + WEAPON.muzzleFlashSeconds;
        sfx.shoot();

        const hitEvent = shot.events.find((e) => e.type === "zombieHit");
        if (hitEvent && hitEvent.type === "zombieHit") {
          hud.set({ ammo: w.ammo, hitTick: hud.get().hitTick + 1, lastHitKilled: hitEvent.killed });
          sfx.hit();
        } else {
          hud.set({ ammo: w.ammo });
        }
        react(shot.events);
      } else if (result === "empty") {
        // dry magazine: reload automatically instead of leaving the player clicking
        sfx.empty();
        if (startReload(w, now)) {
          hud.set({ reloading: true });
          sfx.reloadStart();
        }
      }
    }

    react(manager.update(dt, fx.pose));
    syncHud();
    fx.reloadProgress = reloadProgress(w, now);

    if (manager.status !== "playing") {
      inp.firing = false;
      touch.fire = false;
    }
    reporter.check(manager.status);
  });

  return null;
}

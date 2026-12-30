"use client";

import { useEffect, useRef } from "react";
import type { MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { PLAYER, TOUCH } from "../engine/GameConfig";
import type { GameFx } from "../engine/GameFx";
import { moveVector, resolveMovement } from "../engine/arenaLayout";

export type GameMode = "menu" | "playing" | "paused" | "intermission" | "gameover";

const GAME_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

// First-person camera: no body or head is ever drawn, the camera simply IS the player's eye.
// Everything that changes every frame (look angles, position, held keys) lives in a ref and is applied
// straight to the three.js camera, so React never re-renders while the player moves or looks around.
// `modeRef` is written by the UI; the rig only reads it. It publishes the player's pose in `fx` so the
// weapon can shoot along exactly the direction the player is aiming.
export default function FirstPersonRig({ modeRef, fx }: { modeRef: MutableRefObject<GameMode>; fx: GameFx }) {
  const camera = useThree((s) => s.camera);
  const state = useRef({ yaw: 0, pitch: 0, x: 0, z: 0, keys: new Set<string>() });

  useEffect(() => {
    const s = state.current;
    camera.rotation.order = "YXZ"; // yaw around the world's up axis first, then pitch: no roll creeps in
    camera.position.set(s.x, PLAYER.eyeHeight, s.z);

    const onMouseMove = (e: MouseEvent) => {
      if (modeRef.current !== "playing" || !document.pointerLockElement) return;
      s.yaw -= e.movementX * PLAYER.lookSensitivity;
      s.pitch = Math.max(-PLAYER.maxPitch, Math.min(PLAYER.maxPitch, s.pitch - e.movementY * PLAYER.lookSensitivity));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (modeRef.current === "playing" && GAME_KEYS.has(e.code)) e.preventDefault(); // arrows must not scroll the page
      s.keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => void s.keys.delete(e.code);
    const onBlur = () => s.keys.clear(); // a key released while another window had focus would stay "held"

    document.addEventListener("mousemove", onMouseMove);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [camera, modeRef]);

  useFrame((_, delta) => {
    const s = state.current;
    const dt = Math.min(delta, PLAYER.maxFrameDelta);
    const mode = modeRef.current;

    if (mode === "menu") {
      s.yaw += dt * 0.12; // slow idle turn so the menu has a living backdrop
      s.pitch *= 0.9;
    } else if (mode === "playing") {
      const k = s.keys;
      const inp = fx.input;
      // keyboard and the touch joystick feed the same movement; the joystick is analog (a half push walks at half speed)
      const keyForward = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
      const keyRight = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
      const forward = Math.max(-1, Math.min(1, keyForward + inp.moveForward));
      const right = Math.max(-1, Math.min(1, keyRight + inp.moveRight));
      const mag = Math.min(1, Math.hypot(forward, right));
      if (mag > 0) {
        const v = moveVector({ forward, right }, s.yaw);
        const step = PLAYER.walkSpeed * fx.speedMul * mag * dt;
        const next = resolveMovement({ x: s.x + v.x * step, z: s.z + v.z * step }, PLAYER.bodyRadius);
        s.x = next.x;
        s.z = next.z;
      }

      // touch look: pixels dragged since the last frame
      let lookRad = 0;
      if (inp.lookDx !== 0 || inp.lookDy !== 0) {
        const cap = (v: number) => Math.max(-TOUCH.maxLookPerFrame, Math.min(TOUCH.maxLookPerFrame, v));
        const dYaw = cap(inp.lookDx * TOUCH.lookSensitivity);
        const dPitch = cap(inp.lookDy * TOUCH.lookSensitivity);
        s.yaw -= dYaw;
        s.pitch = Math.max(-PLAYER.maxPitch, Math.min(PLAYER.maxPitch, s.pitch - dPitch));
        lookRad = Math.hypot(dYaw, dPitch);
        inp.lookDx = 0;
        inp.lookDy = 0;
      }
      inp.lookSpeed = inp.lookSpeed * 0.8 + (lookRad / Math.max(dt, 1e-3)) * 0.2; // smoothed: the aim assist reads it

      // the (weak) aim assist's nudge for this frame, computed by the combat controller
      if (inp.assistYaw !== 0 || inp.assistPitch !== 0) {
        s.yaw += inp.assistYaw;
        s.pitch = Math.max(-PLAYER.maxPitch, Math.min(PLAYER.maxPitch, s.pitch + inp.assistPitch));
        inp.assistYaw = 0;
        inp.assistPitch = 0;
      }
    } else {
      const inp = fx.input; // paused / between waves: drop anything queued so the view does not jump on resume
      inp.lookDx = 0;
      inp.lookDy = 0;
      inp.assistYaw = 0;
      inp.assistPitch = 0;
      inp.lookSpeed = 0;
    }

    fx.pose.x = s.x;
    fx.pose.z = s.z;
    fx.pose.yaw = s.yaw;
    fx.pose.pitch = s.pitch;
    camera.position.set(s.x, PLAYER.eyeHeight, s.z);
    camera.rotation.set(s.pitch + fx.cameraKick, s.yaw, 0); // the shot kick is cosmetic: aim itself is not moved
  });

  return null;
}

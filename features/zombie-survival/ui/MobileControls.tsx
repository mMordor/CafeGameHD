"use client";

import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { TOUCH } from "../engine/GameConfig";
import type { GameFx } from "../engine/GameFx";
import { joystickVector, knobOffset } from "../engine/TouchControls";

// On-screen controls for phones and tablets (landscape): a floating joystick on the left half, swipe-to-look on the right
// half, and large fire / reload / pause buttons. Every finger is tracked by its pointer id, so moving, looking and firing
// work at the same time. Nothing here touches React state while playing: finger positions go straight into fx.input.
export default function MobileControls({ fx, onPause }: { fx: GameFx; onPause: () => void }) {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const joy = useRef<{ id: number; cx: number; cy: number } | null>(null);
  const look = useRef<{ id: number; x: number; y: number } | null>(null);

  // when the controls go away (pause, wave over) nothing may stay "held"
  useEffect(() => {
    const inp = fx.input;
    return () => {
      inp.moveForward = 0;
      inp.moveRight = 0;
      inp.lookDx = 0;
      inp.lookDy = 0;
      inp.fire = false;
      inp.reload = false;
    };
  }, [fx]);

  // ---- joystick (left half) ----
  const joyDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (joy.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    joy.current = { id: e.pointerId, cx: e.clientX, cy: e.clientY };
    const b = base.current;
    const k = knob.current;
    if (b && k) {
      b.style.display = "block";
      b.style.left = `${e.clientX}px`;
      b.style.top = `${e.clientY}px`;
      k.style.transform = "translate(0px, 0px)";
    }
  };
  const joyMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const j = joy.current;
    if (!j || j.id !== e.pointerId) return;
    const dx = e.clientX - j.cx;
    const dy = e.clientY - j.cy;
    const v = joystickVector(dx, dy, TOUCH.joystickRadius, TOUCH.deadZone);
    fx.input.moveRight = v.x;
    fx.input.moveForward = -v.y; // dragging up (negative y on screen) walks forward
    const o = knobOffset(dx, dy, TOUCH.joystickRadius);
    if (knob.current) knob.current.style.transform = `translate(${o.x}px, ${o.y}px)`;
  };
  const joyEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (joy.current?.id !== e.pointerId) return;
    joy.current = null;
    fx.input.moveRight = 0;
    fx.input.moveForward = 0;
    if (base.current) base.current.style.display = "none";
  };

  // ---- look (right half) ----
  const lookDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (look.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const lookMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const l = look.current;
    if (!l || l.id !== e.pointerId) return;
    fx.input.lookDx += e.clientX - l.x;
    fx.input.lookDy += e.clientY - l.y;
    l.x = e.clientX;
    l.y = e.clientY;
  };
  const lookEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (look.current?.id === e.pointerId) look.current = null;
  };

  // ---- buttons ----
  const fireDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    fx.input.fire = true;
  };
  const fireUp = () => {
    fx.input.fire = false;
  };

  return (
    <div className="za-touchui" onContextMenu={(e) => e.preventDefault()}>
      <div className="za-zone za-zone-move" onPointerDown={joyDown} onPointerMove={joyMove} onPointerUp={joyEnd} onPointerCancel={joyEnd} />
      <div className="za-zone za-zone-look" onPointerDown={lookDown} onPointerMove={lookMove} onPointerUp={lookEnd} onPointerCancel={lookEnd} />

      <div className="za-joy" ref={base} aria-hidden="true">
        <div className="za-joy-knob" ref={knob} />
      </div>

      <button type="button" className="za-tbtn za-tbtn-pause" aria-label="توقف بازی" onClick={onPause}>
        <span aria-hidden="true">II</span>
      </button>
      <button
        type="button"
        className="za-tbtn za-tbtn-reload"
        aria-label="پر کردن خشاب"
        onPointerDown={() => {
          fx.input.reload = true;
        }}
      >
        <span aria-hidden="true">R</span>
      </button>
      <button
        type="button"
        className="za-tbtn za-tbtn-fire"
        aria-label="شلیک"
        onPointerDown={fireDown}
        onPointerUp={fireUp}
        onPointerCancel={fireUp}
        onLostPointerCapture={fireUp}
      >
        <span aria-hidden="true">شلیک</span>
      </button>
    </div>
  );
}

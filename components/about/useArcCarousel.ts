import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, WheelEvent } from "react";
import { arcParamsFor, arcPose, clamp, dragToPos, focus, poseTransform, snapTarget, stepSpring } from "@/lib/arc";
import type { ArcParams } from "@/lib/arc";
import { usePrefersReducedMotion } from "@/lib/hooks";

// "arch": the cards fan out along a rainbow-shaped arc (edges drop and tilt outward).
// "bowl": the same arc upside down.
const CURVE: "arch" | "bowl" = "arch";
const DIRECTION = CURVE === "arch" ? 1 : -1;

// Engine of the curved carousel: cards ride a real circle (lib/arc.ts), moved by a spring.
// Drag / flick, click a side card, arrow keys, Home/End, buttons, or a horizontal trackpad swipe.
// Positions are written straight to the DOM (no React re-render per frame); React only learns the
// active index. RTL: the "next" card sits on the left.
export function useArcCarousel(count: number) {
  const reduced = usePrefersReducedMotion();
  const reducedRef = useRef(false);
  reducedRef.current = reduced;

  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  const viewRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const geo = useRef<ArcParams>(arcParamsFor(1200, 280, { direction: DIRECTION }));
  // pos / vel are in "cards": pos 2.4 = the third card is 0.4 steps past the center.
  const st = useRef({
    pos: 0, vel: 0, target: 0, raf: 0, last: 0, activeIdx: 0,
    down: false, captured: false, startX: 0, startPos: 0, lastT: 0, dragVel: 0, moved: 0, wheelAt: 0,
  });

  // Starting poses for server rendering (first card centered), so the arc is right before hydration.
  const initial = useMemo<CSSProperties[]>(
    () =>
      Array.from({ length: count }, (_, i) => {
        const p = arcPose(i, geo.current);
        return { transform: poseTransform(p), opacity: p.opacity, zIndex: p.z, "--k": focus(i) } as CSSProperties;
      }),
    [count]
  );

  const apply = useCallback(() => {
    const s = st.current;
    for (let i = 0; i < count; i++) {
      const el = cardRefs.current[i];
      if (!el) continue;
      const off = i - s.pos;
      const p = arcPose(off, geo.current);
      el.style.transform = poseTransform(p);
      el.style.opacity = String(p.opacity);
      el.style.zIndex = String(p.z);
      el.style.pointerEvents = p.interactive ? "auto" : "none";
      el.style.setProperty("--k", focus(off).toFixed(3));
    }
    const a = clamp(Math.round(s.pos), 0, count - 1);
    if (a !== s.activeIdx) {
      s.activeIdx = a;
      setActive(a);
    }
  }, [count]);

  const goTo = useCallback(
    (t: number) => {
      const s = st.current;
      s.target = clamp(t, 0, count - 1);
      if (reducedRef.current) {
        s.pos = s.target;
        s.vel = 0;
        apply();
        return;
      }
      if (s.raf) return; // the running loop reads s.target
      s.last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.032, (now - s.last) / 1000);
        s.last = now;
        const r = stepSpring({ pos: s.pos, vel: s.vel }, s.target, dt);
        s.pos = r.pos;
        s.vel = r.vel;
        apply();
        s.raf = r.settled ? 0 : requestAnimationFrame(tick);
      };
      s.raf = requestAnimationFrame(tick);
    },
    [apply, count]
  );

  // Fit the circle to the viewport and the card size.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const measure = () => {
      const cardW = cardRefs.current[0]?.offsetWidth ?? 280;
      geo.current = arcParamsFor(view.clientWidth, cardW, { direction: DIRECTION });
      apply();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(view);
    const s = st.current;
    return () => {
      ro.disconnect();
      cancelAnimationFrame(s.raf);
      s.raf = 0;
    };
  }, [apply]);

  const next = useCallback(() => goTo(st.current.target + 1), [goTo]);
  const prev = useCallback(() => goTo(st.current.target - 1), [goTo]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const forward = geo.current.rtl ? "ArrowLeft" : "ArrowRight";
    const back = geo.current.rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === forward) {
      e.preventDefault();
      next();
    } else if (e.key === back) {
      e.preventDefault();
      prev();
    } else if (e.key === "Home") {
      e.preventDefault();
      goTo(0);
    } else if (e.key === "End") {
      e.preventDefault();
      goTo(count - 1);
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const s = st.current;
    cancelAnimationFrame(s.raf);
    s.raf = 0;
    s.down = true;
    s.captured = false;
    s.startX = e.clientX;
    s.startPos = s.pos;
    s.lastT = performance.now();
    s.dragVel = 0;
    s.moved = 0;
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const s = st.current;
    if (!s.down) return;
    const dx = e.clientX - s.startX;
    s.moved = Math.max(s.moved, Math.abs(dx));
    if (!s.captured) {
      if (s.moved <= 6) return; // still a click: leave links and cards alone
      s.captured = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already released */
      }
      setDragging(true);
    }
    const nextPos = dragToPos(s.startPos, dx, geo.current.spacing, geo.current.rtl, count);
    const now = performance.now();
    const dt = Math.max(1, now - s.lastT) / 1000;
    s.dragVel = 0.8 * s.dragVel + 0.2 * ((nextPos - s.pos) / dt);
    s.pos = nextPos;
    s.lastT = now;
    apply();
  };
  const onPointerUp = () => {
    const s = st.current;
    if (!s.down) return;
    s.down = false;
    if (!s.captured) return;
    s.captured = false;
    setDragging(false);
    s.vel = s.dragVel;
    goTo(snapTarget(s.pos, s.dragVel, count));
  };
  // A drag must not also "click" the card or link under the pointer.
  const onClickCapture = (e: { preventDefault(): void; stopPropagation(): void }) => {
    const s = st.current;
    if (s.moved > 6) {
      e.preventDefault();
      e.stopPropagation();
      s.moved = 0;
    }
  };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const s = st.current;
    if (Math.abs(e.deltaX) < 30 || Math.abs(e.deltaX) < Math.abs(e.deltaY)) return; // vertical scroll stays normal
    const now = performance.now();
    if (now - s.wheelAt < 450) return;
    s.wheelAt = now;
    const forward = geo.current.rtl ? e.deltaX < 0 : e.deltaX > 0;
    if (forward) next();
    else prev();
  };

  return {
    active,
    dragging,
    next,
    prev,
    goTo,
    /** spread on the viewport element */
    viewProps: {
      ref: viewRef,
      tabIndex: 0,
      onKeyDown,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
      onWheel,
      onClickCapture,
    },
    /** ref callback for card i */
    cardRef: (i: number) => (el: HTMLElement | null) => {
      cardRefs.current[i] = el;
    },
    /** inline style for card i (server-rendered pose) */
    initialStyle: (i: number): CSSProperties => initial[i],
    /** a click on a side card brings it to the center */
    onCardClick: (i: number) => {
      if (i !== st.current.activeIdx) goTo(i);
    },
  };
}

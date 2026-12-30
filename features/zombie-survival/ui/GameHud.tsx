"use client";

import { useSyncExternalStore } from "react";
import { toPersianDigits } from "@/lib/format";
import type { HudStore } from "../engine/HudStore";

// The HUD is a React overlay above the canvas. It re-renders only when the store changes (a shot, a
// reload, a hit, a kill), never per frame.
export default function GameHud({ store, playing }: { store: HudStore; playing: boolean }) {
  const s = useSyncExternalStore(store.subscribe, store.get, store.get);
  const lowAmmo = !s.reloading && s.ammo <= Math.ceil(s.magazine / 5);
  const healthPct = Math.max(0, Math.min(100, (s.health / s.maxHealth) * 100));
  const lowHealth = healthPct <= 30;

  return (
    <>
      {playing && <div className="za-crosshair" aria-hidden="true" />}
      {playing && s.hitTick > 0 && (
        <div key={s.hitTick} className={`za-hitmarker${s.lastHitKilled ? " za-hitmarker-kill" : ""}`} aria-hidden="true" />
      )}
      {playing && s.damageTick > 0 && <div key={s.damageTick} className="za-damage" aria-hidden="true" />}
      {playing && lowHealth && <div className="za-lowhealth" aria-hidden="true" />}

      <div className="za-top">
        <div className="za-stat"><span>موج</span><b>{toPersianDigits(s.wave)}</b></div>
        <div className="za-stat"><span>زامبی باقی‌مانده</span><b>{toPersianDigits(s.remaining)}</b></div>
        <div className="za-stat"><span>امتیاز</span><b>{toPersianDigits(s.score)}</b></div>
        <div className="za-stat"><span>سکه</span><b>{toPersianDigits(s.coins)}</b></div>
      </div>

      {playing && s.countdown > 0 && (
        <div className="za-banner" role="status">
          <div className="za-banner-title">موج {toPersianDigits(s.wave)}</div>
          <div className="za-banner-sub">شروع تا {toPersianDigits(s.countdown)} …</div>
        </div>
      )}

      <div className="za-hud" aria-live="off">
        <div className="za-health" role="img" aria-label={`جان: ${s.health} از ${s.maxHealth}`}>
          <div className={`za-health-fill${lowHealth ? " za-health-low" : ""}`} style={{ width: `${healthPct}%` }} />
          <span className="za-health-text">{toPersianDigits(s.health)}</span>
        </div>
        <div className={`za-ammo${lowAmmo ? " za-ammo-low" : ""}`}>
          <span className="za-ammo-now">{toPersianDigits(s.ammo)}</span>
          <span className="za-ammo-max"> / {toPersianDigits(s.magazine)}</span>
        </div>
        {s.reloading ? (
          <div className="za-reload">در حال پر کردن خشاب…</div>
        ) : lowAmmo ? (
          <div className="za-reload za-reload-hint">برای پر کردن خشاب R را بزنید</div>
        ) : null}
      </div>
    </>
  );
}

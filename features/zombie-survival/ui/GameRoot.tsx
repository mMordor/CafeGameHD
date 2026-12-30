"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Canvas } from "@react-three/fiber";
import { toPersianDigits } from "@/lib/format";
import ArenaScene from "../scenes/ArenaScene";
import ZombiesView from "../scenes/ZombiesView";
import ZombieModelsView, { preloadZombieModels } from "../scenes/ZombieModelsView";
import AssetBoundary from "../scenes/AssetBoundary";
import FirstPersonRig from "../player/FirstPersonRig";
import type { GameMode } from "../player/FirstPersonRig";
import CombatController from "../player/CombatController";
import WeaponView from "../player/WeaponView";
import GameHud from "./GameHud";
import CafeShop from "./CafeShop";
import MobileControls from "./MobileControls";
import { webglAvailable } from "./support";
import {
  GAME_NAME,
  GAME_NAME_FA,
  GRAPHICS_LABELS_FA,
  GRAPHICS_PRESETS,
  GUN_MODEL,
  PLAYER,
  WEAPON,
  isGraphicsChoice,
  resolvePreset,
} from "../engine/GameConfig";
import type { GraphicsChoice } from "../engine/GameConfig";
import { isPortrait } from "../engine/TouchControls";
import { createFx } from "../engine/GameFx";
import { GameManager } from "../engine/GameManager";
import { createHudStore } from "../engine/HudStore";
import { ZOMBIE_MODELS } from "../engine/ZombieConfig";
import { createSfx } from "../audio/Sfx";
import { addRun, loadSave, saveSettings } from "../storage/localSave";
import type { SaveData } from "../storage/localSave";
import "./zombie.css";

const GRAPHICS_ORDER: GraphicsChoice[] = ["auto", "low", "medium", "high"];

type Summary = { wave: number; score: number; coins: number; coinsEarned: number; kills: number; durationSec: number; isBest: boolean };

const clock = (sec: number) => `${toPersianDigits(Math.floor(sec / 60))}:${toPersianDigits(String(sec % 60).padStart(2, "0"))}`;

// Phase 5: arena + first-person camera + weapon + zombies, waves, player health, game over, and the Cafe shop between
// waves. Settings and the best runs are kept in this browser only (localStorage); nothing is sent to the server.
export default function GameRoot() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef<GameMode>("menu"); // read by the 3D parts every frame; never causes a re-render
  const sfx = useRef(createSfx()).current;
  const touchRef = useRef(false); // true on phones/tablets (read inside callbacks)

  const [mode, setMode] = useState<GameMode>("menu");
  const [graphics, setGraphics] = useState<GraphicsChoice>("auto");
  const [sound, setSound] = useState(true);
  const [isTouch, setIsTouch] = useState(false);
  const [canLock, setCanLock] = useState(true);
  const [aimAssist, setAimAssist] = useState(true);
  const [portrait, setPortrait] = useState(false);
  const [webgl, setWebgl] = useState(true); // false when the browser cannot do WebGL at all
  const [contextLost, setContextLost] = useState(false); // the browser took the graphics context away (memory pressure)
  const [save, setSave] = useState<SaveData | null>(null);
  const [runId, setRunId] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);

  const presetName = resolvePreset(graphics, isTouch);
  const preset = GRAPHICS_PRESETS[presetName];

  // One "run" = the mutable game objects for one playthrough. A new run (or a new graphics preset, which limits how many
  // zombies exist at once) builds a fresh set; they are shared with the 3D parts through props and are not React state.
  const run = useMemo(() => {
    const manager = new GameManager({ maxAlive: preset.maxZombies });
    const hud = createHudStore({
      ammo: WEAPON.magazineSize, magazine: WEAPON.magazineSize,
      health: manager.player.health, maxHealth: manager.player.maxHealth,
      wave: manager.wave, remaining: manager.remaining, countdown: Math.ceil(manager.countdown),
    });
    return { id: runId, manager, hud, fx: createFx() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, preset.maxZombies]);

  // browser-only facts and the saved settings
  useEffect(() => {
    const stored = loadSave();
    setSave(stored);
    setGraphics(stored.settings.graphics);
    setSound(stored.settings.sound);
    sfx.setMuted(!stored.settings.sound);
    setWebgl(webglAvailable());
    setAimAssist(stored.settings.aimAssist);
    const touch = window.matchMedia("(pointer: coarse)").matches;
    touchRef.current = touch;
    setIsTouch(touch);
    setCanLock("requestPointerLock" in HTMLElement.prototype);
  }, [sfx]);

  // Medium/High use 3D zombie models (~2 MB): start downloading them while the player is still in the menu.
  useEffect(() => {
    if (preset.zombieModels && webgl) preloadZombieModels();
  }, [preset.zombieModels, webgl]);

  // leaving the page: close the audio context
  useEffect(() => () => sfx.dispose(), [sfx]);

  // the page must not scroll or bounce under the game
  useEffect(() => {
    const prev = document.body.style.overflow;
    const prevOverscroll = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overscrollBehavior = "none"; // no pull-to-refresh / bounce while playing
    return () => {
      document.body.style.overflow = prev;
      document.documentElement.style.overscrollBehavior = prevOverscroll;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Pointer lock drives the play/pause state: ESC (handled by the browser) releases the mouse and pauses.
  useEffect(() => {
    const onLockChange = () => {
      const locked = !!document.pointerLockElement && !!wrapRef.current?.contains(document.pointerLockElement);
      modeRef.current = locked ? "playing" : modeRef.current === "playing" ? "paused" : modeRef.current;
      setMode(modeRef.current);
    };
    document.addEventListener("pointerlockchange", onLockChange);
    return () => {
      document.removeEventListener("pointerlockchange", onLockChange);
      if (document.pointerLockElement) document.exitPointerLock(); // never leave the mouse captured
    };
  }, []);

  // Starts or resumes play. Mouse: capture the pointer (the lock event then switches to "playing"). Touch: there is
  // no pointer lock, so play begins directly. Always called from a tap/click (browsers require it for sound).
  const play = useCallback(() => {
    sfx.unlock();
    if (touchRef.current) {
      modeRef.current = "playing";
      setMode("playing");
      return;
    }
    const canvas = wrapRef.current?.querySelector("canvas");
    if (!canvas || typeof canvas.requestPointerLock !== "function") return;
    const result: unknown = canvas.requestPointerLock();
    if (result instanceof Promise) result.catch(() => {}); // re-locking right after ESC can be refused; the button just works again
  }, [sfx]);

  const pause = useCallback(() => {
    if (modeRef.current !== "playing") return;
    modeRef.current = "paused";
    setMode("paused");
  }, []);

  // Phones: try to go fullscreen and landscape when the game starts (best effort; iPhones refuse both).
  const enterFullscreen = useCallback(() => {
    if (!touchRef.current || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    document.documentElement
      .requestFullscreen()
      .then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
      .catch(() => {});
  }, []);

  // "rotate your phone": portrait on a touch device pauses the game and covers the screen
  useEffect(() => {
    const update = () => setPortrait(touchRef.current && isPortrait(window.innerWidth, window.innerHeight));
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [isTouch]);

  useEffect(() => {
    if (portrait) pause();
  }, [portrait, pause]);

  // switching apps or tabs pauses a touch game (mouse players are paused by the browser releasing the pointer)
  useEffect(() => {
    const onHidden = () => {
      if (document.hidden && touchRef.current) pause();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [pause]);

  // The wave was cleared or the player died: show the matching screen and give the mouse back.
  const onStatus = useCallback(
    (status: "intermission" | "gameover") => {
      const { manager, fx } = run;
      const p = manager.player;
      const durationSec = Math.round(fx.gameTime);
      let isBest = false;
      if (status === "gameover") {
        const r = addRun({ score: p.score, wave: manager.wave, kills: p.kills, coins: p.coinsEarned, durationSec, at: new Date().toISOString() });
        setSave(r.save);
        isBest = r.isBest;
      }
      setSummary({ wave: manager.wave, score: p.score, coins: p.coins, coinsEarned: p.coinsEarned, kills: p.kills, durationSec, isBest });
      modeRef.current = status; // set first so the pointer-lock handler does not mistake this for a pause
      setMode(status);
      if (document.pointerLockElement) document.exitPointerLock();
    },
    [run]
  );

  const startNewRun = useCallback(() => {
    setSummary(null);
    setRunId((n) => n + 1);
    play();
    enterFullscreen();
  }, [play, enterFullscreen]);

  const startNextWave = useCallback(() => {
    run.manager.startNextWave();
    setSummary(null);
    play();
  }, [run, play]);

  const backToMenu = useCallback(() => {
    modeRef.current = "menu";
    setSummary(null);
    setMode("menu");
  }, []);

  const chooseGraphics = (value: string) => {
    if (!isGraphicsChoice(value)) return;
    setGraphics(value);
    setSave(saveSettings({ graphics: value }));
  };

  const chooseSound = (on: boolean) => {
    setSound(on);
    sfx.setMuted(!on);
    setSave(saveSettings({ sound: on }));
  };

  const chooseAimAssist = (on: boolean) => {
    setAimAssist(on);
    setSave(saveSettings({ aimAssist: on }));
  };

  const best = save?.runs[0];
  const credit = GUN_MODEL.credit;
  const zombieCredits = Object.values(ZOMBIE_MODELS).flatMap((m) => (m.credit ? [m.credit] : [])); // only models with known credits

  const soundToggle = (
    <label className="za-check">
      <input type="checkbox" checked={sound} onChange={(e) => chooseSound(e.target.checked)} />
      <span>صدا</span>
    </label>
  );

  return (
    <div className={`za-root${isTouch ? " za-touch" : ""}`} ref={wrapRef}>
      <div className="za-canvas-wrap">
        {webgl && (
        <Canvas
          key={presetName} // antialias is fixed when the context is created, so a preset change rebuilds the canvas
          shadows={preset.shadows}
          dpr={preset.dpr}
          gl={{ antialias: preset.antialias, powerPreference: "high-performance" }}
          camera={{ fov: 75, near: 0.1, far: 200, position: [0, PLAYER.eyeHeight, 0] }}
          onCreated={({ gl }) => {
            // Phones can lose the graphics context under memory pressure: stop and tell the player instead of a frozen screen.
            gl.domElement.addEventListener("webglcontextlost", (e) => {
              e.preventDefault();
              setContextLost(true);
              pause();
            });
          }}
        >
          <ArenaScene preset={preset} />
          {preset.zombieModels ? (
            // 3D models; until they have loaded (or if they cannot be loaded) the built-in zombie is shown
            <AssetBoundary label="zombie models" fallback={<ZombiesView key={run.id} manager={run.manager} castShadow={preset.shadows} />}>
              <Suspense fallback={<ZombiesView key={run.id} manager={run.manager} castShadow={preset.shadows} />}>
                <ZombieModelsView key={run.id} manager={run.manager} castShadow={preset.shadows} />
              </Suspense>
            </AssetBoundary>
          ) : (
            <ZombiesView key={run.id} manager={run.manager} castShadow={preset.shadows} />
          )}
          <FirstPersonRig key={`rig${run.id}`} modeRef={modeRef} fx={run.fx} />
          <CombatController key={`combat${run.id}`} modeRef={modeRef} fx={run.fx} hud={run.hud} manager={run.manager} sfx={sfx} onStatus={onStatus} aimAssist={isTouch && aimAssist} />
          <WeaponView fx={run.fx} />
        </Canvas>
        )}
      </div>

      {isTouch && mode === "playing" && <MobileControls key={`touch${run.id}`} fx={run.fx} onPause={pause} />}

      {(mode === "playing" || mode === "paused") && <GameHud key={`hud${run.id}`} store={run.hud} playing={mode === "playing"} />}

      {mode === "menu" && (
        <div className="za-overlay">
          <section className="za-panel" aria-labelledby="za-title">
            <h1 id="za-title" className="za-title">{GAME_NAME}</h1>
            <p className="za-subtitle">{GAME_NAME_FA}</p>

            {isTouch ? (
              <ul className="za-help">
                <li><kbd>سمت چپ</kbd> انگشت را بکشید تا حرکت کنید</li>
                <li><kbd>سمت راست</kbd> انگشت را بکشید تا به اطراف نگاه کنید</li>
                <li><kbd>شلیک</kbd> نگه‌داشتن دکمه = رگبار</li>
                <li><kbd>R</kbd> پر کردن خشاب · <kbd>II</kbd> توقف</li>
              </ul>
            ) : (
              <ul className="za-help">
                <li><kbd>W A S D</kbd> حرکت</li>
                <li><kbd>ماوس</kbd> نگاه کردن و نشانه‌گیری</li>
                <li><kbd>کلیک چپ</kbd> شلیک (نگه‌داشتن = رگبار)</li>
                <li><kbd>R</kbd> پر کردن خشاب</li>
                <li><kbd>ESC</kbd> توقف بازی</li>
              </ul>
            )}
            <p className="za-note">
              در آرنا با موج‌های زامبی بجنگید؛ با هر موج سخت‌تر می‌شود. اگر جانتان تمام شود بازی تمام می‌شود. بعد از هر موج به فروشگاه کافه می‌روید و با سکه‌هایتان نوشیدنی و غذا برای ارتقا می‌خرید.
            </p>

            {!webgl && (
              <p className="za-warn" role="alert">
                مرورگر شما از گرافیک سه‌بعدی (WebGL) پشتیبانی نمی‌کند یا غیرفعال است. مرورگر خود را به‌روز کنید یا شتاب سخت‌افزاری را روشن کنید.
              </p>
            )}
            {isTouch && (
              <p className="za-note">برای بهترین تجربه گوشی را افقی (landscape) نگه دارید.</p>
            )}
            {!isTouch && !canLock && (
              <p className="za-warn" role="alert">
                این مرورگر کنترل ماوس بازی را پشتیبانی نمی‌کند. از یک مرورگر جدید روی رایانه یا از گوشی استفاده کنید.
              </p>
            )}

            {best && (
              <p className="za-best">
                بهترین امتیاز شما: {toPersianDigits(best.score)} (موج {toPersianDigits(best.wave)})
              </p>
            )}

            <label className="za-field">
              <span>کیفیت تصویر</span>
              <select value={graphics} onChange={(e) => chooseGraphics(e.target.value)}>
                {GRAPHICS_ORDER.map((g) => (
                  <option key={g} value={g}>{GRAPHICS_LABELS_FA[g]}</option>
                ))}
              </select>
            </label>
            <div className="za-field">{soundToggle}</div>
            {isTouch && (
              <div className="za-field">
                <label className="za-check">
                  <input type="checkbox" checked={aimAssist} onChange={(e) => chooseAimAssist(e.target.checked)} />
                  <span>کمک نشانه‌گیری (فقط کمی به سمت نزدیک‌ترین زامبی هدایت می‌کند)</span>
                </label>
              </div>
            )}

            <div className="za-actions">
              <button type="button" className="za-btn za-btn-primary" onClick={startNewRun} disabled={!webgl || (!isTouch && !canLock)}>
                شروع بازی
              </button>
              <Link href="/" className="za-btn">بازگشت به سایت</Link>
            </div>
            <p className="za-foot">تنظیمات و امتیازها فقط در همین مرورگر ذخیره می‌شوند.</p>
            <p className="za-credit">
              مدل تفنگ: «{credit.title}» اثر{" "}
              <a href={credit.sourceUrl} target="_blank" rel="noopener noreferrer">{credit.author}</a>{" "}
              (مجوز <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer">{credit.licenseName}</a>)
            </p>
            <p className="za-credit">
              مدل زامبی‌ها:{" "}
              {zombieCredits.map((c, i) => (
                <span key={c.title}>
                  {i > 0 && "، "}
                  «{c.title}» اثر{" "}
                  {c.sourceUrl ? <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">{c.author}</a> : c.author}{" "}
                  ({c.licenseUrl ? <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer">{c.licenseName}</a> : c.licenseName}){c.changesFa ? ` — ${c.changesFa}` : ""}
                </span>
              ))}
            </p>
          </section>
        </div>
      )}

      {mode === "paused" && (
        <div className="za-overlay">
          <section className="za-panel" aria-labelledby="za-paused">
            <h2 id="za-paused" className="za-title za-title-sm">بازی متوقف شد</h2>
            <div className="za-field za-field-center">{soundToggle}</div>
            <div className="za-actions">
              <button type="button" className="za-btn za-btn-primary" onClick={play}>ادامه</button>
              <button type="button" className="za-btn" onClick={backToMenu}>منوی اصلی</button>
            </div>
          </section>
        </div>
      )}

      {mode === "intermission" && summary && (
        <div className="za-overlay">
          <section className="za-panel za-panel-wide" aria-labelledby="za-cleared">
            <h2 id="za-cleared" className="za-title za-title-sm">موج {toPersianDigits(summary.wave)} تمام شد!</h2>
            <p className="za-note za-note-tight">
              امتیاز: <b>{toPersianDigits(summary.score)}</b> · زامبی‌های کشته‌شده: <b>{toPersianDigits(summary.kills)}</b> · پاداش پاک‌سازی موج به امتیاز و سکه‌هایتان اضافه شد.
            </p>
            <CafeShop manager={run.manager} sfx={sfx} />
            <div className="za-actions">
              <button type="button" className="za-btn za-btn-primary" onClick={startNextWave}>شروع موج {toPersianDigits(summary.wave + 1)}</button>
            </div>
          </section>
        </div>
      )}

      {mode === "gameover" && summary && (
        <div className="za-overlay za-overlay-dead">
          <section className="za-panel" aria-labelledby="za-over">
            <h2 id="za-over" className="za-title za-title-sm za-title-dead">بازی تمام شد</h2>
            {summary.isBest && <p className="za-best">رکورد جدید!</p>}
            <dl className="za-stats">
              <div><dt>امتیاز نهایی</dt><dd>{toPersianDigits(summary.score)}</dd></div>
              <div><dt>بالاترین موج</dt><dd>{toPersianDigits(summary.wave)}</dd></div>
              <div><dt>زامبی‌های کشته‌شده</dt><dd>{toPersianDigits(summary.kills)}</dd></div>
              <div><dt>سکه‌های کسب‌شده</dt><dd>{toPersianDigits(summary.coinsEarned)}</dd></div>
              <div><dt>مدت بازی</dt><dd>{clock(summary.durationSec)}</dd></div>
            </dl>
            <div className="za-actions">
              <button type="button" className="za-btn za-btn-primary" onClick={startNewRun}>بازی دوباره</button>
              <button type="button" className="za-btn" onClick={backToMenu}>منوی اصلی</button>
              <Link href="/" className="za-btn">بازگشت به سایت</Link>
            </div>
          </section>
        </div>
      )}

      {contextLost && (
        <div className="za-rotate" role="alert">
          <div>
            <p>ارتباط با کارت گرافیک قطع شد</p>
            <small>مرورگر منابع گرافیکی را آزاد کرد (معمولاً به‌خاطر کمبود حافظه). برای ادامه صفحه را دوباره بارگذاری کنید.</small>
            <div className="za-actions" style={{ marginTop: 16 }}>
              <button type="button" className="za-btn za-btn-primary" onClick={() => window.location.reload()}>بارگذاری مجدد</button>
            </div>
          </div>
        </div>
      )}

      {portrait && (
        <div className="za-rotate" role="alert">
          <div>
            <div className="za-rotate-icon" aria-hidden="true" />
            <p>لطفاً گوشی را بچرخانید</p>
            <small>این بازی در حالت افقی (landscape) بازی می‌شود.</small>
          </div>
        </div>
      )}
    </div>
  );
}

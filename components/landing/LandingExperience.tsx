"use client";

import React, { useState, useEffect, useRef } from "react";
import Cafe from "@/public/images/cafe.png";
import Game from "@/public/images/game.png";
import Logo from "@/public/images/Logo.png";
import Link from "next/link";
import Image from "next/image";
import FloatingParticles from "./FloatingParticles";

type ActiveZone = "gamenet" | "cafe" | null;

export default function LandingExperience() {
  const [activeZone, setActiveZone] = useState<ActiveZone>(null);
  const [mouseOffset, setMouseOffset] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLElement>(null);

  // افکت پارالاکس ملایم با حرکت موس روی دسکتاپ
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (window.innerWidth <= 768) return;
      const x = (e.clientX / window.innerWidth - 0.5) * 2;
      const y = (e.clientY / window.innerHeight - 0.5) * 2;
      setMouseOffset({ x, y });
    };

    const handleMouseLeave = () => {
      setMouseOffset({ x: 0, y: 0 });
    };

    window.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseleave", handleMouseLeave);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, []);

  // محاسبه ارتفاع داینامیک هر نیمه بر اساس هاور یا تاچ
  const gamenetHeight = activeZone === "gamenet" ? "h-[63dvh]" : activeZone === "cafe" ? "h-[37dvh]" : "h-[50dvh]";

  const cafeHeight = activeZone === "cafe" ? "h-[63dvh]" : activeZone === "gamenet" ? "h-[37dvh]" : "h-[50dvh]";

  // محاسبه موقعیت خط جداکننده وسط و نشان مرکزی
  const dividerTop = activeZone === "gamenet" ? "top-[63dvh]" : activeZone === "cafe" ? "top-[37dvh]" : "top-1/2";

  return (
    <main
      ref={containerRef}
      dir="rtl"
      className="relative w-screen h-[100dvh] overflow-hidden bg-[#06060b] text-white select-none font-sans"
    >
      {/* ذرات شناور */}
      <FloatingParticles splitPosition={ activeZone === "gamenet" ? 0.63 : activeZone === "cafe" ? 0.37 : 0.5 }  particleCount={100}/>

      {/* =========================================
          نیمه بالایی: گیم‌نت (GAMENET ZONE)
      ========================================= */}
      <div
        aria-label="ورود به بخش گیم نت"
        onMouseEnter={() => setActiveZone("gamenet")}
        onMouseLeave={() => setActiveZone(null)}
        onFocus={() => setActiveZone("gamenet")}
        onBlur={() => setActiveZone(null)}
        className={`pane-top group relative flex items-center justify-center w-full overflow-hidden no-underline text-inherit transition-[height] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-cyan-400 focus-visible:-outline-offset-4 ${gamenetHeight}`}
      >
        {/* تصویر پس‌زمینه گیم‌نت با پارالاکس و زوم */}
        <div
          className="absolute -inset-6 bg-cover bg-center transition-transform duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
          style={{
            backgroundImage:
              `url(${Game.src})`,
            transform: `scale(${
              activeZone === "gamenet" ? 1.11 : 1.04
            }) translate3d(${mouseOffset.x * -14}px, ${mouseOffset.y * -10}px, 0)`,
          }}
        />

        {/* لایه گرادینت نئون سایبرپانک */}
        <div
          className={`absolute inset-0 transition-opacity duration-500 ${
            activeZone === "cafe" ? "opacity-95" : "opacity-90"
          }`}
          style={{
            background:
              "radial-gradient(circle at 50% 45%, rgba(0, 240, 255, 0.16), transparent 60%), linear-gradient(180deg, rgba(6, 7, 15, 0.72) 0%, rgba(12, 10, 32, 0.85) 65%, rgba(6, 6, 11, 0.96) 100%)",
          }}
        />

        {/* پترن شبکه گیمینگ (Grid) */}
        <div
          className={`absolute inset-0 pointer-events-none transition-opacity duration-700 ${
            activeZone === "gamenet" ? "opacity-100" : "opacity-45"
          }`}
          style={{
            backgroundImage:
              "linear-gradient(rgba(0, 240, 255, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(0, 240, 255, 0.08) 1px, transparent 1px)",
            backgroundSize: "44px 44px",
            maskImage:
              "radial-gradient(ellipse at center, black 35%, transparent 80%)",
          }}
        />

        {/* افکت اسکن‌لاین مانیتور */}
        <div
          className="absolute inset-0 pointer-events-none opacity-45"
          style={{
            background:
              "repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.015) 0px, rgba(255, 255, 255, 0.015) 1px, transparent 1px, transparent 3px)",
          }}
        />

        {/* گوشه‌های HUD */}
        <div className="absolute top-6 right-7 w-7 h-7 border-t-2 border-r-2 border-cyan-400/45 pointer-events-none transition-all duration-500 group-hover:border-cyan-400 group-hover:scale-110 max-sm:hidden" />
        <div className="absolute top-6 left-7 w-7 h-7 border-t-2 border-l-2 border-cyan-400/45 pointer-events-none transition-all duration-500 group-hover:border-cyan-400 group-hover:scale-110 max-sm:hidden" />

        {/* محتوای مرکزی گیم‌نت */}
        <div className="relative z-10 flex flex-col items-center text-center max-w-2xl px-6 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-1">
          {/* بج وضعیت */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold tracking-wide mb-3.5 bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 shadow-[0_0_20px_rgba(0,240,255,0.2)] backdrop-blur-md">
            <span className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_10px_#00f0ff] animate-pulse" />
            <span>PRO GAMING & ESPORTS ARENA</span>
          </div>

          {/* عنوان اصلی با افکت گلیچ */}
          <h1
            data-text="گیم‌نت HD"
            className="glitch-title relative text-3xl sm:text-5xl md:text-[3.4rem] font-black leading-tight tracking-tight mb-2.5 drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)] animate-glitch"
          >
            گیم‌نت HD
       
          </h1>

          {/* توضیحات */}
          <p className="text-sm sm:text-base md:text-lg text-white/85 leading-relaxed max-w-xl mb-5 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
            سیستم‌های گیمینگ پرچم‌دار، اتاق‌های VIP اختصاصی، کنسول‌های نسل نهم و
            تورنمنت‌های هیجان‌انگیز با پینگ پایین و تجهیزات حرفه‌ای
          </p>

          {/* دکمه بصری (کل بخش لینک است) */}
          <Link href="/gamenet" className="cursor-pointer inline-flex items-center gap-3 px-7 py-3 rounded-xl text-sm sm:text-base font-bold text-cyan-300 bg-cyan-400/10 border border-cyan-400/60 shadow-[0_0_25px_rgba(0,240,255,0.2)] backdrop-blur-md transition-all duration-300 group-hover:bg-cyan-400 group-hover:text-[#041016] group-hover:shadow-[0_0_35px_rgba(0,240,255,0.65)] group-hover:scale-105">
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="6" y1="12" x2="10" y2="12" />
              <line x1="8" y1="10" x2="8" y2="14" />
              <line x1="15" y1="13" x2="15.01" y2="13" />
              <line x1="18" y1="11" x2="18.01" y2="11" />
              <rect x="2" y="6" width="20" height="12" rx="4" />
            </svg>
            <span>ورود به بخش گیم‌نت</span>
            <svg
              className="w-4 h-4 transition-transform duration-300 group-hover:-translate-x-1.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
          </Link>
        </div>
      </div>

      {/* =========================================
          خط مرزی درخشان و نشان مرکزی (VS / برند)
      ========================================= */}
      <div
        className={`pointer-events-none absolute inset-x-0 z-20 flex items-center justify-center -translate-y-1/2 transition-[top] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${dividerTop}`}
      >
        {/* خط نوری افقی */}
        <div
          className="w-full h-[2px]"
          style={{
            background:
              "linear-gradient(90deg, transparent 0%, #00f0ff 22%, #a855f7 50%, #f59e0b 78%, transparent 100%)",
            boxShadow:
              "0 0 18px rgba(0, 240, 255, 0.65), 0 0 22px rgba(245, 158, 11, 0.55)",
          }}
        />

        {/* نشان مرکزی */}
        <div
          className={`absolute flex flex-col items-center justify-center w-16 h-16 sm:w-[74px] sm:h-[74px] rounded-full bg-[#090910]/95 backdrop-blur-xl border-2 transition-all duration-500 ${
            activeZone === "gamenet"
              ? "scale-110 border-cyan-400 shadow-[0_0_32px_rgba(0,240,255,0.65)]"
              : activeZone === "cafe"
              ? "scale-110 border-amber-400 shadow-[0_0_32px_rgba(245,158,11,0.65)]"
              : "border-white/20 shadow-[0_0_30px_rgba(0,0,0,0.9),0_0_20px_rgba(168,85,247,0.4)]"
          }`}
        >
          <Image src={Logo} alt="Cafe HD" className="w-[60px] h-[60px]"/>
        </div>
      </div>

      {/* =========================================
          نیمه پایینی: کافه (CAFE LOUNGE)
      ========================================= */}
      <div
        
        aria-label="ورود به بخش کافه"
        onMouseEnter={() => setActiveZone("cafe")}
        onMouseLeave={() => setActiveZone(null)}
        onFocus={() => setActiveZone("cafe")}
        onBlur={() => setActiveZone(null)}
        className={`group relative flex items-center justify-center w-full overflow-hidden no-underline text-inherit  transition-[height] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-amber-400 focus-visible:-outline-offset-4 ${cafeHeight}`}
      >
        {/* تصویر پس‌زمینه کافه با پارالاکس و زوم */}
        <div
          className="absolute -inset-6 bg-cover bg-center transition-transform duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
          style={{
            backgroundImage:
              `url(${Cafe.src})`,
            transform: `scale(${
              activeZone === "cafe" ? 1.11 : 1.04
            }) translate3d(${mouseOffset.x * 14}px, ${mouseOffset.y * 10}px, 0)`,
          }}
        />

        {/* لایه گرادینت گرم و مدرن کافه */}
        <div
          className={`absolute inset-0 transition-opacity duration-500 ${
            activeZone === "gamenet" ? "opacity-95" : "opacity-90"
          }`}
          style={{
            background:
              "radial-gradient(circle at 50% 55%, rgba(245, 158, 11, 0.18), transparent 60%), linear-gradient(0deg, rgba(10, 7, 5, 0.78) 0%, rgba(24, 15, 9, 0.85) 65%, rgba(6, 6, 11, 0.96) 100%)",
          }}
        />

        {/* پترن نقطه‌ای لطیف */}
        <div
          className={`absolute inset-0 pointer-events-none transition-opacity duration-700 ${
            activeZone === "cafe" ? "opacity-100" : "opacity-45"
          }`}
          style={{
            backgroundImage:
              "radial-gradient(rgba(251, 191, 36, 0.12) 1px, transparent 1px)",
            backgroundSize: "26px 26px",
            maskImage:
              "radial-gradient(ellipse at center, black 35%, transparent 80%)",
          }}
        />

        {/* گوشه‌های HUD */}
        <div className="absolute bottom-6 right-7 w-7 h-7 border-b-2 border-r-2 border-amber-400/45 pointer-events-none transition-all duration-500 group-hover:border-amber-400 group-hover:scale-110 max-sm:hidden" />
        <div className="absolute bottom-6 left-7 w-7 h-7 border-b-2 border-l-2 border-amber-400/45 pointer-events-none transition-all duration-500 group-hover:border-amber-400 group-hover:scale-110 max-sm:hidden" />

        {/* محتوای مرکزی کافه */}
        <div className="relative z-10 flex flex-col items-center text-center max-w-2xl px-6 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-y-1">
          {/* بج وضعیت */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold tracking-wide mb-3.5 bg-amber-500/15 border border-amber-400/40 text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.2)] backdrop-blur-md">
            <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_10px_#f59e0b] animate-pulse" />
            <span>SPECIALTY COFFEE • ENERGY BAR</span>
          </div>

          {/* عنوان اصلی */}
          <h2 className="text-3xl sm:text-5xl md:text-[3.4rem] font-black leading-tight tracking-tight mb-2.5 drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)]">
            کافه HD
          </h2>

          {/* توضیحات */}
          <p className="text-sm sm:text-base md:text-lg text-white/85 leading-relaxed max-w-xl mb-5 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
            قهوه‌های تخصصی، نوشیدنی‌های انرژی‌زا و دست‌ساز، میان‌وعده‌های تازه و
            فضایی دنج برای استراحت و گپ‌وگفت بین رقابت‌ها
          </p>

          {/* دکمه بصری */}
          <Link href="/cafe" className="cursor-pointer inline-flex items-center gap-3 px-7 py-3 rounded-xl text-sm sm:text-base font-bold text-amber-300 bg-amber-500/15 border border-amber-400/60 shadow-[0_0_25px_rgba(245,158,11,0.2)] backdrop-blur-md transition-all duration-300 group-hover:bg-amber-400 group-hover:text-[#1a0f04] group-hover:shadow-[0_0_35px_rgba(245,158,11,0.65)] group-hover:scale-105">
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
              <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
              <line x1="6" y1="1" x2="6" y2="4" />
              <line x1="10" y1="1" x2="10" y2="4" />
              <line x1="14" y1="1" x2="14" y2="4" />
            </svg>
            <span>ورود به منوی کافه</span>
            <svg
              className="w-4 h-4 transition-transform duration-300 group-hover:-translate-x-1.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
          </Link>
        </div>
      </div>
    </main>
  );
}
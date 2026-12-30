'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import type { PublicSlide } from '@/lib/gamenet/types';
import LoopingVideo from './LoopingVideo';

interface HeroSliderProps {
  slides: PublicSlide[];
}

export default function HeroSlider({ slides }: HeroSliderProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [phase, setPhase] = useState<'enter' | 'exit'>('enter');

  useEffect(() => {
    if (slides.length <= 1) return;

    const interval = setInterval(() => {
      // ۱. شروع انیمیشن خروج متن‌ها و محو شدن اسلاید فعلی
      setPhase('exit');

      // ۲. پس از ۶۵۰ میلی‌ثانیه، اسلاید بعدی جایگزین و انیمیشن ورود اجرا می‌شود
      setTimeout(() => {
        setCurrentIndex((prev) => (prev + 1) % slides.length);
        setPhase('enter');
      }, 650);
    }, 6000);

    return () => clearInterval(interval);
  }, [slides.length]);

  if (!slides || slides.length === 0) return null;

  const current = slides[currentIndex] ?? slides[0];
  const stateClass = phase === 'enter' ? 'reveal-enter' : 'reveal-exit';

  return (
    <section className="relative h-[90vh] w-full overflow-hidden bg-[#0b0f17] text-white flex items-center px-6 lg:px-20 border-b border-gray-800/80 select-none z-20">
      {/* لایه تصاویر پس‌زمینه با افکت Cross-Zoom و Blur */}
      {slides.map((slide, index) => {
        const isActive = index === currentIndex;
        return (
          <div
            key={slide.id}
            className={`absolute inset-0 transition-all duration-1000 ease-out ${
              isActive
                ? phase === 'enter'
                  ? 'opacity-100 scale-100 blur-0 z-0'
                  : 'opacity-40 scale-105 blur-sm z-0'
                : 'opacity-0 scale-110 blur-md -z-10 pointer-events-none'
            }`}
          >
            <div className={`relative w-full h-full ${isActive ? 'hero-bg-active' : ''}`}>
              {slide.posterUrl && (
                <Image
                  src={slide.posterUrl}
                  alt=""
                  fill
                  priority={index === 0}
                  sizes="100vw"
                  unoptimized={slide.posterUrl.startsWith('http')}
                  className="object-cover object-center"
                />
              )}
              {slide.videoUrl && <LoopingVideo src={slide.videoUrl} poster={slide.posterUrl} active={isActive} eager={index === 0} />}
            </div>

            {/* گرادینت‌های سینمایی برای عمق تصویر و خوانایی متن */}
            <div className="absolute inset-0 bg-gradient-to-l from-[#0b0f17] via-[#0b0f17]/75 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0b0f17] via-transparent to-[#0b0f17]/50" />
          </div>
        );
      })}

      {/* محتوای متنی با انیمیشن پله‌ای (Staggered Masked Reveal) */}
      <div className="relative z-10 w-full max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-6">
          {/* ۱. برچسب */}
          <div className="reveal-mask">
            <div
              style={{ transitionDelay: phase === 'enter' ? '50ms' : '0ms' }}
              className={`reveal-item ${stateClass} inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cyan-500/15 backdrop-blur-md border border-cyan-500/30 text-cyan-300 text-xs font-semibold`}
            >
              <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
              {current.badge}
            </div>
          </div>

          {/* ۲. عنوان اصلی */}
          <div className="reveal-mask py-1">
            <h1
              style={{ transitionDelay: phase === 'enter' ? '160ms' : '60ms' }}
              className={`reveal-item ${stateClass} text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-[1.28] drop-shadow-lg`}
            >
              {current.title}
            </h1>
          </div>

          {/* ۳. توضیحات */}
          <div className="reveal-mask">
            <p
              style={{ transitionDelay: phase === 'enter' ? '270ms' : '110ms' }}
              className={`reveal-item ${stateClass} text-gray-300 text-sm sm:text-base leading-relaxed max-w-xl`}
            >
              {current.description}
            </p>
          </div>

        </div>
      </div>

      {/* شماره‌گذار با انیمیشن چرخش عمودی (Odometer) */}
      <div className="absolute bottom-8 left-8 lg:left-20 z-20 flex items-center gap-4">
        <div className="text-sm font-mono tracking-widest text-gray-400 flex items-center gap-1.5">
          <div className="h-7 overflow-hidden flex items-center">
            <span
              className={`inline-block text-white font-bold text-lg transition-all duration-500 ease-out ${
                phase === 'enter'
                  ? 'translate-y-0 opacity-100'
                  : '-translate-y-full opacity-0'
              }`}
            >
              {String(currentIndex + 1).padStart(2, '0')}
            </span>
          </div>
          <span>/</span>
          <span>{String(slides.length).padStart(2, '0')}</span>
        </div>

        {/* نوار پیشرفت نرم */}
        <div className="w-28 h-1 bg-white/15 rounded-full overflow-hidden backdrop-blur-sm">
          <div
            className="h-full bg-gradient-to-r from-cyan-400 to-fuchsia-500 transition-all duration-700 ease-out"
            style={{ width: `${((currentIndex + 1) / slides.length) * 100}%` }}
          />
        </div>
      </div>
    </section>
  );
}
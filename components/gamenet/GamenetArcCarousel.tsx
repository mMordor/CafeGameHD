'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import type { PublicGame } from '@/lib/gamenet/types';
import LoopingVideo from './LoopingVideo';

export default function GamenetArcCarousel({ games }: { games: PublicGame[] }) {
  const [activeIndex, setActiveIndex] = useState(0);

  if (games.length === 0) return null;
  const activeItem = games[activeIndex] ?? games[0];

  return (
    <section className="relative max-w-8xl mx-auto px-6 lg:px-20 my-28 z-20">
      {/* هدر بخش */}
      <div className="text-center max-w-2xl mx-auto mb-12">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-semibold mb-4">
          <span>🎮</span> آرشیو تخصصی کافه گیم HD
        </div>
        <h2 className="text-3xl lg:text-4xl font-black text-white tracking-tight">
          میدان بازی‌های گیم‌نت
        </h2>
        <p className="text-gray-400 text-sm mt-3 leading-relaxed">
          از Dota 2 و شوترهای نفس‌گیر تا فوتبال، مسابقه و واقعیت مجازی؛ هر سلیقه‌ای داری، اینجا یه بازی برات هست. اسلاید کن، انتخاب کن، خودتو محک بزن...
        </p>
      </div>

      {/* نمایشگر اصلی کاروسل */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-[#121824]/80 border border-gray-800/80 rounded-3xl p-6 lg:p-10 backdrop-blur-md shadow-2xl relative overflow-hidden">
        
        {/* تصویر فعال با انیمیشن */}
        <div className="lg:col-span-9 relative h-[340px] sm:h-[700px] rounded-2xl overflow-hidden shadow-2xl border border-gray-800">
          {/* The picture shows while the clip loads (and alone when the game has no clip). */}
          {activeItem.imageUrl && (
            <Image
              key={`img-${activeItem.id}`}
              src={activeItem.imageUrl}
              unoptimized={activeItem.imageUrl.startsWith('http')}
              alt={activeItem.videoUrl ? '' : activeItem.title}
              fill
              sizes="(max-width: 1024px) 100vw, 60vw"
              className={`object-cover object-center transition-all duration-700 ${activeItem.videoUrl ? '' : 'hover:scale-105'}`}
            />
          )}
          {/* Plays by itself, muted, in a loop, with no controls; the game you pick restarts it. */}
          {activeItem.videoUrl && (
            <LoopingVideo
              key={`clip-${activeItem.id}`}
              src={activeItem.videoUrl}
              poster={activeItem.imageUrl}
              active
              eager
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0b0f17] via-transparent to-transparent opacity-80" />
          
        </div>

        {/* لیست گزینه‌ها و اطلاعات توضیحی */}
        <div className="lg:col-span-3 flex flex-col justify-between space-y-6">
          <div>
            <span className="text-xs font-mono text-fuchsia-400 bg-fuchsia-500/10 px-3 py-1 rounded-md border border-fuchsia-500/20">
              {activeItem.category}
            </span>
            <h3 className="text-2xl font-black text-white mt-4 mb-3">
              {activeItem.title}
            </h3>
            <p className="text-gray-300 text-sm leading-relaxed">
              {activeItem.description}
            </p>
          </div>

          {/* دکمه‌های انتخاب اسلاید / تب‌ها */}
          <div className="space-y-3 pt-4 border-t border-gray-800">
            {games.map((item, index) => {
              const isSelected = index === activeIndex;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveIndex(index)}
                  className={`w-full text-right px-4 py-3 rounded-xl transition-all flex items-center justify-between text-xs font-bold ${
                    isSelected
                      ? 'bg-gradient-to-r from-cyan-500/20 to-blue-500/20 border border-cyan-500/40 text-cyan-300 shadow-lg'
                      : 'bg-gray-900/50 border border-gray-800/60 text-gray-400 hover:bg-gray-800/50 hover:text-white'
                  }`}
                >
                  <span>{item.title}</span>
                  <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-cyan-400 animate-ping' : 'bg-gray-700'}`} />
                </button>
              );
            })}
          </div>
        </div>

      </div>
    </section>
  );
}
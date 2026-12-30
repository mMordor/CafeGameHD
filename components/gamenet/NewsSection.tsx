import React from 'react';
import type { PublicNews } from '@/lib/gamenet/types';
import NewsCard from './NewsCard';

export default function NewsSection({ newsList }: { newsList: PublicNews[] }) {
  if (newsList.length === 0) return null;
  return (
    <section className="max-w-7xl mx-auto px-6 lg:px-20 my-16">
      {/* هدر بخش اخبار */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-full bg-fuchsia-500 animate-pulse shadow-lg shadow-fuchsia-500/50"></span>
          <h2 className="text-xl lg:text-4xl font-bold tracking-tight text-white">
            جدیدترین اخبار و اطلاعیه‌ها
          </h2>
        </div>
      </div>

      {/* گرید کارت‌های اخبار */}
      <div className="grid grid-cols-1 gap-6">
        {newsList.map((item) => (
          <NewsCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}

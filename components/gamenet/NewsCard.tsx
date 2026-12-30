import React from 'react';
import Link from 'next/link';
import type { PublicNews } from '@/lib/gamenet/types';
import { formatDateTimeFa } from '@/lib/gamenet/format';
import { NEWS_BADGE } from './accent';

export default function NewsCard({ item }: { item: PublicNews }) {
  return (
    <div className="group bg-[#121824]/90 backdrop-blur-sm border border-gray-800/80 rounded-2xl p-6 hover:border-fuchsia-500/50 hover:bg-[#161d2b] transition-all duration-300 flex flex-col justify-between shadow-xl">
      <div>
        {/* دسته‌بندی و تاریخ */}
        <div className="flex justify-between items-center mb-4">
          <span className={`text-[11px] px-3 py-1 rounded-md border font-medium ${NEWS_BADGE[item.color] ?? NEWS_BADGE.cyan}`}>
            {item.category}
          </span>
          <span className="text-[11px] text-gray-500 font-mono">{formatDateTimeFa(item.publishedAt)}</span>
        </div>

        {/* عنوان خبر */}
        <h3 className="font-bold text-xl text-white group-hover:text-cyan-300 transition-colors mb-3 leading-snug">
          {item.title}
        </h3>

        {/* خلاصه متن */}
        <p className="text-base text-gray-400 leading-relaxed ">{item.summary}</p>
      </div>

      {/* لینک جزئیات (فقط وقتی ادمین وارد کرده باشد) */}
      {item.linkText && item.linkUrl && (
        <div className="mt-6 pt-4 border-t border-gray-800/60 flex items-center justify-between text-xs">
          <Link
            href={item.linkUrl}
            className="text-cyan-400 hover:text-cyan-300 font-semibold inline-flex items-center gap-1 transition-colors"
          >
            {item.linkText}
          </Link>
        </div>
      )}
    </div>
  );
}

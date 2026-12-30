import React from 'react';
import type { PublicEvent } from '@/lib/gamenet/types';
import TournamentCard from './TournamentCard';

export default function TournamentsSection({ events }: { events: PublicEvent[] }) {
  if (events.length === 0) return null;
  return (
    <section id="tournaments" className="max-w-7xl mx-auto px-6 lg:px-20 my-28">
      {/* هدر بخش مسابقات */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse shadow-lg shadow-cyan-400/50"></span>
          <h2 className="text-2xl lg:text-4xl font-black text-white tracking-tight">
            مسابقات و رویدادهای پیش‌رو ...
          </h2>
        </div>
      </div>

      {/* گرید کارت‌های مسابقات */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {events.map((event) => (
          <TournamentCard key={event.id} event={event} />
        ))}
      </div>
    </section>
  );
}

import Link from 'next/link';
import React from 'react';
import type { PublicEvent } from '@/lib/gamenet/types';
import { formatDateTimeFa } from '@/lib/gamenet/format';
import { formatToman, toPersianDigits } from '@/lib/format';
import { EVENT_BUTTON, EVENT_STATUS } from './accent';
import EventRegisterButton from './EventRegisterButton';

// Capacity color follows how full the event is (not chosen by hand).
function capacityColor(filled: number, total: number | null): string {
  if (!total) return 'text-gray-300';
  const ratio = filled / total;
  if (ratio >= 1) return 'text-rose-400';
  if (ratio >= 0.75) return 'text-amber-400';
  return 'text-emerald-400';
}

export default function TournamentCard({ event }: { event: PublicEvent }) {
  const status = EVENT_STATUS[event.status] ?? EVENT_STATUS.open;
  const accepting = event.status === 'open' || event.status === 'almost_full';
  const buttonClass = EVENT_BUTTON[event.accent] ?? EVENT_BUTTON.cyan;
  const capacity = event.capacityTotal
    ? `${toPersianDigits(event.capacityFilled)} از ${toPersianDigits(event.capacityTotal)}`
    : '—';

  return (
    <div className="group bg-[#121824]/90 backdrop-blur-md border border-gray-800/80 rounded-3xl p-7 lg:p-8 hover:border-cyan-500/40 transition-all duration-300 flex flex-col justify-between shadow-2xl">
      <div>
        {/* برچسب وضعیت و نام بازی */}
        <div className="flex justify-between items-center mb-5">
          <span className={`text-xs px-3 py-1 rounded-full border font-semibold ${status.badge}`}>{status.label}</span>
          <span className="text-xs text-gray-400 font-mono tracking-wide">{event.gameName}</span>
        </div>

        {/* عنوان و توضیحات */}
        <h3 className="text-lg lg:text-xl font-bold text-white group-hover:text-cyan-300 transition-colors mb-3 leading-snug">
          {event.title}
        </h3>
        <p className="text-xs sm:text-sm text-gray-400 leading-relaxed mb-8">{event.description}</p>
      </div>

      <div>
        {/* اطلاعات آماری (جوایز، ظرفیت، زمان شروع) */}
        <div className="grid grid-cols-3 gap-2 bg-[#0b0f17]/80 p-4 rounded-2xl border border-gray-800/60 mb-6 text-center">
          <div>
            <div className="text-[11px] text-gray-500 font-medium">مجموع جوایز</div>
            <div className="text-xs sm:text-sm font-black text-cyan-400 mt-1 font-mono">
              {event.prizePool ? formatToman(event.prizePool) : '—'}
            </div>
          </div>
          <div className="border-x border-gray-800/80">
            <div className="text-[11px] text-gray-500 font-medium">ظرفیت</div>
            <div className={`text-xs sm:text-sm font-black mt-1 font-mono ${capacityColor(event.capacityFilled, event.capacityTotal)}`}>
              {capacity}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-gray-500 font-medium">زمان شروع</div>
            <div className="text-xs sm:text-sm font-black text-gray-200 mt-1 font-mono">
              {formatDateTimeFa(event.startAt, true)}
            </div>
          </div>
        </div>

        {accepting && event.registration === 'link' ? (
          <Link
            href={event.buttonLink || '/reserve'}
            className={`w-full py-3.5 rounded-xl font-extrabold text-xs tracking-wider transition-all duration-300 shadow-lg inline-flex items-center justify-center ${buttonClass}`}
          >
            {event.buttonText}
          </Link>
        ) : event.canRegister ? (
          <EventRegisterButton eventId={event.id} eventTitle={event.title} label={event.buttonText} className={buttonClass} />
        ) : (
          <span className="w-full py-3.5 rounded-xl font-extrabold text-xs tracking-wider inline-flex items-center justify-center bg-gray-800 text-gray-500 cursor-not-allowed">
            {status.label}
          </span>
        )}
      </div>
    </div>
  );
}

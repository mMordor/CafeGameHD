import React from 'react'
import type { PublicVideo } from '@/lib/gamenet/types'

export default function videosCard({ video, isCafe, selected, viewsLabel, onclick }: { video: PublicVideo, isCafe: boolean, selected: boolean, viewsLabel: string, onclick: () => void }) {
    return (
        <div
            key={video.id}
            onClick={()=>onclick()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onclick() } }}
            aria-label={video.title}
            aria-current={selected ? 'true' : undefined}
            className={`group relative rounded-2xl overflow-hidden bg-[#0c0f1a] border transition-all duration-500 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:hover:-translate-y-2 ${selected ? 'ring-2 ring-white/40' : ''} ${isCafe
                    ? "border-amber-500/20 hover:border-amber-400/70 hover:shadow-[0_12px_35px_rgba(245,158,11,0.2)]"
                    : "border-cyan-500/20 hover:border-cyan-400/70 hover:shadow-[0_12px_35px_rgba(0,240,255,0.2)]"
                }`}
        >
            {/* بخش تصویر کاور (Thumbnail) */}
            <div className="relative aspect-video w-full overflow-hidden">
                {video.thumbnailUrl ? (
                    <img
                        src={video.thumbnailUrl}
                        alt={video.title}
                        className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                    />
                ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#1a2236] to-[#0c0f1a]" />
                )}

                {/* گرادینت تیره روی کاور */}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0c0f1a] via-black/30 to-transparent opacity-80 group-hover:opacity-60 transition-opacity" />

                {/* بج دسته‌بندی */}
                <span
                    className={`absolute top-3 right-3 px-2.5 py-1 rounded-lg text-[11px] font-bold backdrop-blur-md border ${isCafe
                            ? "bg-amber-500/20 border-amber-400/40 text-amber-300"
                            : "bg-cyan-500/20 border-cyan-400/40 text-cyan-300"
                        }`}
                >
                    {isCafe ? 'کافه' : 'گیم‌نت'}
                </span>

                {/* زمان ویدیو */}
                {video.duration && (
                    <span className="absolute bottom-3 left-3 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-black/75 text-gray-200 border border-white/10">
                        {video.duration}
                    </span>
                )}

                {/* دکمه Play مرکزی */}
                <div className="absolute inset-0 flex items-center justify-center">
                    <div
                        className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center backdrop-blur-md border transition-all duration-300 group-hover:scale-110 ${isCafe
                                ? "bg-amber-500/25 border-amber-400 text-amber-300 group-hover:bg-amber-400 group-hover:text-black shadow-[0_0_25px_rgba(245,158,11,0.5)]"
                                : "bg-cyan-500/25 border-cyan-400 text-cyan-300 group-hover:bg-cyan-400 group-hover:text-black shadow-[0_0_25px_rgba(0,240,255,0.5)]"
                            }`}
                    >
                        <svg
                            className="w-6 h-6 fill-current translate-x-[1px]"
                            viewBox="0 0 24 24"
                        >
                            <polygon points="5 3 19 12 5 21 5 3" />
                        </svg>
                    </div>
                </div>
            </div>

            {/* اطلاعات متنی زیر کارت */}
            <div className="p-3.5 sm:p-4">
                <h3 className="text-sm sm:text-base min-h-[2.75rem] font-bold text-gray-100 leading-snug line-clamp-2 group-hover:text-white transition-colors">
                    {video.title}
                </h3>
                <div className="flex items-center justify-between mt-3 pt-3 border-t border-gray-800/70 text-xs text-gray-400">
                    <span>{viewsLabel}</span>
                    <span
                        className={`font-semibold flex items-center gap-1 ${isCafe ? "text-amber-400" : "text-cyan-400"
                            }`}
                    >
                        تماشای ویدیو
                        <svg
                            className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-1"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                        >
                            <line x1="19" y1="12" x2="5" y2="12" />
                            <polyline points="12 19 5 12 12 5" />
                        </svg>
                    </span>
                </div>
            </div>
        </div>
    )
}

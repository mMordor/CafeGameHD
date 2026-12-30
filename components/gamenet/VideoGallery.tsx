"use client";

import React, { useRef, useState } from "react";
import type { PublicVideo } from "@/lib/gamenet/types";
import { formatNumber } from "@/lib/format";
import VideosCard from "./videosCard";

// Plays the selected video: Aparat/YouTube through an iframe, direct files with <video>.
// (The embed address was produced and allow-listed by the server, see lib/gamenet/video.ts.)
function Player({ video, autoplay }: { video: PublicVideo; autoplay: boolean }) {
  if (video.provider === "file") {
    return (
      <video
        key={video.id}
        src={video.embedUrl}
        poster={video.thumbnailUrl || undefined}
        controls
        playsInline
        preload="metadata"
        autoPlay={autoplay}
        className="w-full h-full bg-black"
      />
    );
  }
  const src = video.provider === "youtube" && autoplay ? `${video.embedUrl}?autoplay=1&rel=0` : video.embedUrl;
  return (
    <iframe
      key={video.id}
      src={src}
      title={video.title}
      allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      className="w-full h-full"
    />
  );
}

export default function VideoGallery({ videos }: { videos: PublicVideo[] }) {
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [userPicked, setUserPicked] = useState(false); // autoplay only after a click
  const [views, setViews] = useState<Record<string, number>>({});
  const counted = useRef<Set<string>>(new Set());
  const playerRef = useRef<HTMLDivElement>(null);

  if (videos.length === 0) return null;

  const filteredVideos = activeFilter === "all" ? videos : videos.filter((v) => v.category === activeFilter);
  const current = filteredVideos.find((v) => v.id === selectedId) ?? filteredVideos[0];

  function pick(video: PublicVideo) {
    setSelectedId(video.id);
    setUserPicked(true);
    playerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    // Count one view per video per page visit (the server also rate-limits).
    if (counted.current.has(video.id)) return;
    counted.current.add(video.id);
    fetch(`/api/gamenet/videos/${video.id}/view`, { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.views === "number") setViews((prev) => ({ ...prev, [video.id]: d.views }));
      })
      .catch(() => {});
  }

  return (
    <section dir="rtl" className="relative py-20 px-4 sm:px-8  text-white overflow-hidden z-20">
      <div className="bg-[#121824]/80 border border-gray-800/80 rounded-3xl p-4 sm:p-6 lg:p-10 backdrop-blur-md shadow-2xl relative overflow-hidden w-full max-w-7xl mx-auto z-10">
        {/* هدر بخش و فیلترها */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 sm:gap-6 mb-8 sm:mb-12">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 mb-3">
              <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
              <span>MEDIA & HIGHLIGHTS</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-black tracking-tight leading-snug">
              گالری ویدیوها و{" "}
              <span className="bg-gradient-to-l from-cyan-400 to-amber-400 bg-clip-text text-transparent">
                لحظات هیجان‌انگیز
              </span>
            </h2>
          </div>

          {/* دکمه‌های فیلتر دسته‌بندی */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 bg-[#0d101b] p-1.5 rounded-2xl border border-gray-800/80 w-full md:w-auto">
            {[
              { id: "all", label: "همه ویدیوها" },
              { id: "gamenet", label: "گیم‌نت" },
              { id: "cafe", label: "کافه و بار" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveFilter(tab.id)}
                className={`flex-1 md:flex-none px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all duration-300 cursor-pointer ${
                  activeFilter === tab.id
                    ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-[0_0_20px_rgba(6,182,212,0.4)]"
                    : "text-gray-400 hover:text-white hover:bg-white/5"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* پخش‌کننده ویدیوی انتخاب‌شده */}
        {current && (
          <div ref={playerRef} className="w-full max-w-3xl lg:max-w-4xl 2xl:max-w-5xl mx-auto mb-8 sm:mb-10 scroll-mt-24">
            <div className="relative aspect-video w-full rounded-xl sm:rounded-2xl overflow-hidden shadow-2xl border border-gray-800 bg-black">
              <Player video={current} autoplay={userPicked} />
            </div>
            <h3 className="mt-3 sm:mt-4 text-base sm:text-lg font-bold text-gray-100 leading-snug">{current.title}</h3>
          </div>
        )}

        {/* شبکه کارت‌های ویدیو: هر کارت حداقل ۱۵ ریم عرض دارد، پس روی موبایل یک ستون بزرگ و خوانا،
            روی تبلت دو ستون و روی دسکتاپ سه تا چهار ستون می‌شود. */}
        <div className="border-t border-gray-800/70 pt-6 sm:pt-8">
          {filteredVideos.length === 0 ? (
            <p className="text-center text-gray-400 text-sm py-6">ویدیویی در این دسته وجود ندارد.</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4 sm:gap-6">
              {filteredVideos.map((video) => (
                <VideosCard
                  key={video.id}
                  video={video}
                  isCafe={video.category === "cafe"}
                  selected={video.id === current?.id}
                  viewsLabel={`${formatNumber(views[video.id] ?? video.views)} بازدید`}
                  onclick={() => pick(video)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

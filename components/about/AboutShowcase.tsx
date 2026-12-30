"use client";
import { useEffect, useState } from "react";
import { SITE } from "@/lib/config";
import { toPersianDigits } from "@/lib/format";
import type { about_item } from "@/lib/aboutItems";
import { useArcCarousel } from "./useArcCarousel";
import { motion, AnimatePresence } from "motion/react";

// Card background tones, by position in the list (the data shape has no color field).
const pad = (n: number) => toPersianDigits(String(n).padStart(2, "0"));

// Layout (light page): small logo + page counter top-left, huge headline top-right, a curved arc of
// cards in the middle (small image on the sides, big image when centered), the active title huge
// bottom-left, and its description + controls bottom-right.
export default function AboutShowcase({ items }: { items: about_item[] }) {
  const c = useArcCarousel(items.length);
  const item = items[c.active];
  const [background, setBackground] = useState(item.img_big);
  const [previousBackground, setPreviousBackground] = useState<string | null>(null);

  useEffect(() => {
    if (background === item.img_big) return;

    setPreviousBackground(background);
    setBackground(item.img_big);
    const timer = window.setTimeout(() => {
      setPreviousBackground(null);
    }, 1200);

    return () => window.clearTimeout(timer);

  }, [item.img_big, background]);

  return (
    <section className="relative isolate min-h-screen overflow-hidden bg-black pt-24 text-white md:pt-28" aria-labelledby="ab-title">

      <div className="absolute inset-0 z-0 overflow-hidden">
        {previousBackground && (
          <div
            key={`old-${previousBackground}`}
            className="absolute inset-0 animate-[fade-out_1.2s_ease-in-out_forwards] bg-cover bg-center"
            style={{
              backgroundImage: `url(${previousBackground})`,
            }}
          />
        )}

        <div
          key={`new-${background}`}
          className="absolute inset-0 animate-[fade-in_1.2s_ease-in-out_forwards] bg-cover bg-center"
          style={{
            backgroundImage: `url(${background})`,
          }}
        />

        <div className="absolute inset-0 bg-black/55" />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-black/30" />
      </div>

      <header className="relative z-20 mx-auto flex w-full max-w-[1600px] items-start justify-between gap-6 px-6 py-5 md:px-12 lg:px-20">
        {/* Brand */}
        <div className="flex items-center gap-5 hidden sm:block">
         
        </div>

        {/* Page title */}
        <h1
          id="ab-title"
          className="max-w-[280px] text-right text-3xl font-black leading-tight text-white md:text-5xl lg:text-6xl"
        >
          درباره
          <br />
          <span className="ltr text-white/50">{SITE.name}</span>
        </h1>
      </header>

      <main className="relative z-10 mx-auto grid min-h-[75vh] w-full max-w-[1600px] grid-cols-1 items-center gap-35 sm:gap-0 px-6 pb-12 md:px-12 lg:grid-cols-2 lg:gap-6 lg:px-20">

        {/* Left: Content */}
        <div className=" flex flex-col justify-center order-2 sm:order-1">

          {/* Active title */}
          <div className="mb-6 h-[7.5rem] overflow-hidden md:h-[10.5rem]" aria-live="polite">
            <AnimatePresence mode="wait">
              <motion.h2
                key={item.id}
                initial={{ opacity: 0, y: 50, filter: "blur(10px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, y: -30, filter: "blur(6px)" }}
                transition={{
                  duration: 0.65,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="line-clamp-2 max-w-xl text-5xl font-black leading-tight tracking-tight text-white md:text-7xl"
              >
                {item.title}
              </motion.h2>
            </AnimatePresence>
          </div>

          {/* Description */}
          <div className="h-36 overflow-hidden md:h-40">     
            <AnimatePresence mode="wait">
              <motion.p
                key={`desc-${item.id}`}
                initial={{ opacity: 0, y: 25 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{
                  duration: 0.5,
                  delay: 0.12,
                  ease: "easeOut",
                }}
                className="mb-10 max-w-lg text-base leading-9 text-white/65 md:text-lg"
                >
                {item.desc}
              </motion.p>
            </AnimatePresence>
          </div>

          {/* Carousel Controls */}
          <div className="mt-8 flex items-center gap-4">
            <button
              type="button"
              onClick={c.prev}
              disabled={c.active === 0}
              aria-label="اسلاید قبلی"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 text-white transition hover:bg-white hover:text-black disabled:cursor-not-allowed disabled:opacity-30"
            >
              →
            </button>

            <span className="min-w-16 text-center text-sm font-semibold text-white/70">
              {pad(c.active + 1)} / {pad(items.length)}
            </span>

            <button
              type="button"
              onClick={c.next}
              disabled={c.active === items.length - 1}
              aria-label="اسلاید بعدی"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 text-white transition hover:bg-white hover:text-black disabled:cursor-not-allowed disabled:opacity-30"
            >
              ←
            </button>
          </div>
        </div>

        {/* Right: Carousel */}
        <div className=" flex items-center justify-center order-1 sm:order-2 md:h-[280px] lg:h-[680px]">

            <div className="relative z-10 w-full max-w-[750px] [--cw:clamp(180px,17vw,240px)] max-[800px]:[--cw:clamp(160px,48vw,210px)] sm:translate-y-0 md:translate-y-25  lg:translate-y-35">
              <div
              className={`relative z-10 h-[200px] w-full touch-pan-y select-none [overscroll-behavior-x:contain] md:h-[520px] ${
                c.dragging ? "cursor-grabbing" : "cursor-grab"
              }`}
              role="group"
              aria-label="کارت‌ها. با کلیدهای جهت‌دار جابه‌جا شوید."
              {...c.viewProps}
            >
              {items.map((it, i) => (
                <article
                  key={it.id}
                  ref={c.cardRef(i)}
                  className={`absolute left-1/2 top-[12px] w-[var(--cw)] aspect-[3/4] overflow-hidden border rounded-[34px] cursor-pointer [will-change:transform,opacity] [backface-visibility:hidden] shadow-[0_10px_24px_rgba(20,20,26,0.1),0_30px_64px_rgba(20,20,26,0.16)] ${
                    i === c.active
                      ? "cursor-default shadow-[0_16px_34px_rgba(20,20,26,0.14),0_50px_100px_rgba(20,20,26,0.26)]"
                      : ""
                  }`}
                  style={c.initialStyle(i)}
                  aria-hidden={i === c.active ? undefined : true}
                  aria-roledescription="slide"
                  onClick={() => c.onCardClick(i)}
                >
                  {/* Small image (shown while the card is on the side of the arc) */}
                  <div className="absolute inset-0 grid place-items-center [opacity:calc(1-var(--k))]">
                    <img
                      src={it.img_small}
                      alt=""
                      className="h-full w-full object-cover pointer-events-none"
                      loading={i <= 1 ? "eager" : "lazy"}
                      decoding="async"
                      draggable={false}
                    />
                  </div>

                  {/* Big image (cross-fades in as the card reaches the center) */}
                  <div className="absolute inset-0 grid place-items-center [opacity:var(--k)] [transform:scale(calc(0.9+0.1*var(--k)))]">
                    <img
                      src={it.img_big}
                      alt=""
                      className="h-full w-full object-cover pointer-events-none"
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                    />
                  </div>

                </article>
              ))}
            </div>
          </div>
        </div>

      </main>
    </section>
  );
}

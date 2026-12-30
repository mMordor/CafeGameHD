'use client';

import { useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import Logo from '@/public/images/Logo.png';

import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
  useMotionValueEvent,
} from 'framer-motion';
import Image from 'next/image';
import './CharacterParallax.css';

// =====================================================
// TYPES
// =====================================================

export type CharacterSide = 'left' | 'right';

// One figure per scene. The picture is placed by the layout in CharacterParallax.css (it is never
// stretched: it is scaled to fit the room that is left), so a character only needs to describe ITS PICTURE:
export type CharacterConfig = {
  id: string;
  name: string;
  src: string;
  // The half of the screen the figure stands in on landscape screens (the text takes the other half).
  side: CharacterSide;
  // width / height of the picture file (e.g. 783 / 820).
  ratio: number;
  // Empty (transparent) margin of the PNG at its left / right, as a share of its width (0 to 1). It lets the
  // layout centre the VISIBLE figure and put it exactly at the screen edge. Measure it once per picture.
  padLeft?: number;
  padRight?: number;
  // true when the picture is cut off at its OUTER edge (a bust, a crop): it then touches the screen edge
  // instead of keeping a little air around it.
  bleed?: boolean;
  // Visual size multiplier (1 = fit the available room).
  scale?: number;
  rotate?: number;
};

type CharacterParallaxProps = {
  characters?: CharacterConfig[];
  showTitle?: boolean;
};

// =====================================================
// CONFIGURATION
// =====================================================

const INTRO_END = 0.12;
const SCENE_COUNT = 4;

export const GAMENET_PARALLAX_CHARACTERS: CharacterConfig[] = [
  {
    id: 'csgo',
    name: 'Counter-Strike',
    src: '/images/gamenet/characters/csgo.png', // 783 x 820, cut off at the bottom
    side: 'left',
    ratio: 783 / 820,
    padLeft: 0.072,
    padRight: 0.042,
  },
  {
    id: 'dota2',
    name: 'Dota 2',
    src: '/images/gamenet/characters/dota2.png', // 760 x 760, whole figure
    side: 'right',
    ratio: 760 / 760,
    padLeft: 0.108,
    padRight: 0.139,
  },
  {
    id: 'battlefield',
    name: 'Battlefield',
    src: '/images/gamenet/characters/battlefield.png', // 750 x 1228, whole figure
    side: 'left',
    ratio: 750 / 1228,
    padLeft: 0,
    padRight: 0.035,
  },
  {
    id: 'gta',
    name: 'GTA',
    src: '/images/gamenet/characters/gta.png', // 438 x 562, cut off at the right and at the bottom
    side: 'right',
    ratio: 438 / 562,
    padLeft: 0.226,
    padRight: 0,
    bleed: true,
  },
];

// =====================================================
// STORY DATA
// =====================================================

const SCENES = [
  {
    number: '01',
    label: 'DISCOVER',
    title: 'همیشه چیزی برای هیجان وجود دارد',
    highlight: 'هیجان',
    description:
      'از اطلاعیه‌های مهم و تخفیف‌های ویژه تا رویدادهای جذاب؛ هیچ اتفاقی در گیم‌نت از چشم تو دور نمی‌ماند.',
    feature: 'اسلایدر و اطلاعیه‌های ویژه',
    accent: '#00E5FF',
  },
  {
    number: '02',
    label: 'STAY UPDATED',
    title: 'از آخرین اتفاقات باخبر باش',
    highlight: 'اتفاقات',
    description:
      'جدیدترین اخبار، اطلاعیه‌ها و مطالب گیمینگ را دنبال کن. محتوای تازه همیشه در دسترس توست.',
    feature: 'اخبار و اطلاعیه‌ها',
    accent: '#A78BFA',
  },
  {
    number: '03',
    label: 'EXPLORE GAMES',
    title: 'بازی بعدی خودت را پیدا کن',
    highlight: 'بازی',
    description:
      'دنیایی از بازی‌های محبوب و هیجان‌انگیز را کشف کن؛ تصاویر و ویدئوها به تو کمک می‌کنند انتخاب بهتری داشته باشی.',
    feature: 'معرفی بازی‌ها',
    accent: '#FB923C',
  },
  {
    number: '04',
    label: 'COMPETE',
    title: 'برای رقابت آماده‌ای؟',
    highlight: 'رقابت',
    description:
      'در مسابقات شرکت کن، با بازیکنان دیگر رقابت کن و از رویدادهای ویژه گیم‌نت جا نمان.',
    feature: 'مسابقات و رویدادها',
    accent: '#F43F8E',
  },
];

// =====================================================
// SCROLL RANGES
// =====================================================

function getSceneRange(index: number) {
  const availableProgress = 1 - INTRO_END;
  const sceneDuration = availableProgress / SCENE_COUNT;

  const start = INTRO_END + index * sceneDuration;
  const end = start + sceneDuration;

  const fadeDuration = 0.035;

  return {
    start,
    enter: start + fadeDuration,
    leave: end - fadeDuration,
    end,
  };
}

// =====================================================
// SHARED FADE ANIMATION
// =====================================================

function useSceneOpacity(
  progress: ReturnType<typeof useScroll>['scrollYProgress'],
  range: ReturnType<typeof getSceneRange>,
) {
  return useTransform(
    progress,
    [range.start, range.enter, range.leave, range.end],
    [0, 1, 1, 0],
  );
}

// =====================================================
// SCENE (text + figure)
// =====================================================

function Scene({
  scene,
  character,
  index,
  progress,
}: {
  scene: (typeof SCENES)[number];
  character?: CharacterConfig;
  index: number;
  progress: ReturnType<typeof useScroll>['scrollYProgress'];
}) {
  const range = getSceneRange(index);
  const opacity = useSceneOpacity(progress, range);

  const padLeft = character?.padLeft ?? 0;
  const padRight = character?.padRight ?? 0;
  const side = character?.side ?? 'left';

  // Shares of the figure's drawn width used by the CSS to move the picture (see CharacterParallax.css).
  const figureVars = character
    ? ({
        '--r': character.ratio,
        // portrait: centre the visible figure
        '--cs': (padRight - padLeft) / 2,
        // landscape: pull the visible figure to its outer screen edge
        '--es': side === 'left' ? -padLeft : padRight,
        '--k': character.scale ?? 1,
        '--rot': `${character.rotate ?? 0}deg`,
      } as CSSProperties)
    : undefined;

  return (
    <motion.div
      dir="rtl"
      className="cp-scene"
      data-side={side}
      data-bleed={character?.bleed ? 'true' : 'false'}
      style={{ opacity }}
    >
      <div className="cp-text">
        <div className="cp-text-inner">
          {/* Number and category */}

          <div className="cp-meta">
            <span
              className="font-mono text-sm font-bold tracking-[.25em]"
              style={{ color: scene.accent }}
            >
              {scene.number}
            </span>

            <span className="h-px w-10" style={{ background: scene.accent }} />

            <span className="text-[9px] font-bold tracking-[.22em] text-white/45 sm:text-xs">
              {scene.label}
            </span>
          </div>

          {/* Heading */}

          <h2 className="cp-title">
            {scene.title.split(scene.highlight)[0]}

            <span
              className="inline-block"
              style={{
                color: scene.accent,
                textShadow: `0 0 35px ${scene.accent}55`,
              }}
            >
              {scene.highlight}
            </span>

            {scene.title.split(scene.highlight)[1]}
          </h2>

          {/* Description */}

          <p className="cp-desc">{scene.description}</p>

          {/* Feature */}

          <div className="cp-feature">
            <span
              className="inline-flex items-center gap-3 rounded-full border px-4 py-2.5 text-[10px] font-bold text-white/85 backdrop-blur-xl sm:px-5 sm:py-3 sm:text-xs"
              style={{
                borderColor: `${scene.accent}45`,
                background: `${scene.accent}15`,
              }}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{
                  background: scene.accent,
                  boxShadow: `0 0 12px ${scene.accent}`,
                }}
              />

              {scene.feature}
            </span>
          </div>
        </div>
      </div>

      <div className="cp-art" style={figureVars} aria-hidden="true">
        <div className="cp-stage">
          {character && (
            <img
              className="cp-figure"
              src={character.src}
              alt=""
              draggable={false}
              decoding="async"
              loading="eager"
              onError={(event) => {
                event.currentTarget.style.display = 'none';
              }}
            />
          )}
        </div>
      </div>
    </motion.div>
  );
}

// =====================================================
// INTRO SCENE
// =====================================================

function IntroScene({
  progress,
}: {
  progress: ReturnType<typeof useScroll>['scrollYProgress'];
}) {
  const opacity = useTransform(
    progress,
    [0, 0.035, INTRO_END - 0.025, INTRO_END],
    [0, 1, 1, 0],
  );
  const reduced = Boolean(useReducedMotion());

  return (
    <motion.div className="cp-intro" style={{ opacity }} dir="rtl">
      <div className="relative z-10 mx-auto max-w-3xl">

        {/* Welcome badge */}

        <div className="cp-intro-badge mb-7 inline-flex items-center gap-3 rounded-full border border-cyan-400/20 bg-cyan-400/5 px-5 py-2.5 backdrop-blur-xl">
          <span className="h-2 w-2 animate-pulse rounded-full bg-cyan-400 shadow-[0_0_14px_#00E5FF]" />

          <span className="text-[10px] font-bold tracking-[.25em] text-cyan-300 sm:text-xs">
            WELCOME TO GAME NET
          </span>
        </div>

        {/* Main heading */}

        <h1 className="cp-intro-title">
          به دنیای
          <span className="block bg-gradient-to-l from-cyan-300 via-blue-400 to-purple-500 bg-clip-text text-transparent">
            CAFE GAME HD
          </span>
          خوش آمدی
        </h1>

        {/* Description */}

        <p className="cp-intro-desc">
          دنیایی از بازی‌ها، اخبار، رقابت‌ها و اتفاقات هیجان‌انگیز
          در انتظار توست.
        </p>

        {/* Scroll instruction */}

        <div className="cp-intro-hint">
          <span className="text-[10px] font-bold tracking-[.25em] text-white/40 sm:text-xs">
            برای کشف دنیای گیم‌نت اسکرول کن
          </span>

          <div className="flex h-11 w-7 items-start justify-center rounded-full border border-cyan-400/40 p-2">
            <motion.div
              className="h-2 w-1 rounded-full bg-cyan-400 shadow-[0_0_10px_#00E5FF]"
              animate={reduced ? {} : { y: [0, 13, 0] }}
              transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
            />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// =====================================================
// BACKGROUND
// =====================================================

function SceneBackground() {
  return (
    <>
      {/* Main ambient light */}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `
            radial-gradient(
              ellipse at 50% 55%,
              rgba(0,229,255,.10),
              transparent 45%
            ),
            radial-gradient(
              ellipse at 0% 60%,
              rgba(139,92,246,.13),
              transparent 40%
            ),
            radial-gradient(
              ellipse at 100% 50%,
              rgba(244,63,142,.10),
              transparent 40%
            ),
            #08090F
          `,
        }}
      />

      {/* Grid */}

      <div
        aria-hidden="true"
        className="
          pointer-events-none
          absolute
          inset-0
          opacity-[.12]
        "
        style={{
          backgroundImage: `
            linear-gradient(
              rgba(255,255,255,.08) 1px,
              transparent 1px
            ),
            linear-gradient(
              90deg,
              rgba(255,255,255,.08) 1px,
              transparent 1px
            )
          `,
          backgroundSize: '70px 70px',
          maskImage:
            'radial-gradient(ellipse at center, black, transparent 80%)',
        }}
      />

      {/* Edge gradients */}

      <div className="
        pointer-events-none
        absolute
        inset-x-0
        top-0
        z-30
        h-24
        bg-gradient-to-b
        from-[#08090F]
        to-transparent
      " />

      <div className="
        pointer-events-none
        absolute
        inset-x-0
        bottom-0
        z-30
        h-32
        bg-gradient-to-t
        from-[#08090F]
        to-transparent
      " />

      <div className="
        pointer-events-none
        absolute
        inset-y-0
        left-0
        z-30
        w-12
        bg-gradient-to-r
        from-[#08090F]
        to-transparent
        sm:w-24
      " />

      <div className="
        pointer-events-none
        absolute
        inset-y-0
        right-0
        z-30
        w-12
        bg-gradient-to-l
        from-[#08090F]
        to-transparent
        sm:w-24
      " />

      {/* Logo watermark (behind the scenes) */}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center"
      >
        <Image alt="" src={Logo} className="w-65 sm:w-100 opacity-10" />
      </div>
    </>
  );
}

// =====================================================
// MAIN COMPONENT
// =====================================================

export default function CharacterParallax({
  characters = GAMENET_PARALLAX_CHARACTERS,
  showTitle = true,
}: CharacterParallaxProps) {
  const sectionRef = useRef<HTMLElement>(null);

  const reducedMotion = Boolean(useReducedMotion());

  const [activeStep, setActiveStep] = useState(0);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end end'],
  });

  // Progress bar

  const progressWidth = useTransform(
    scrollYProgress,
    [0, 1],
    ['0%', '100%'],
  );

  // Current scene indicator

  useMotionValueEvent(
    scrollYProgress,
    'change',
    (value) => {
      if (value < INTRO_END) {
        setActiveStep(0);
        return;
      }

      const step = Math.min(
        SCENE_COUNT,
        Math.floor(
          ((value - INTRO_END) / (1 - INTRO_END)) * SCENE_COUNT,
        ) + 1,
      );

      setActiveStep(step);
    },
  );

  return (
    <section
      ref={sectionRef}
      aria-label="معرفی امکانات گیم‌نت"
      className="
        relative
        isolate
        h-[420vh]
        bg-[#08090F]
      "
    >
      {/* Sticky Stage */}

      <div className="
        sticky
        top-0
        h-[100svh]
        overflow-hidden
      ">

        <SceneBackground />

        {/* Top Branding */}

        {showTitle && (
          <div className="
            pointer-events-none
            absolute
            left-0
            right-0
            top-6
            z-40
            flex
            justify-center
            px-4
            sm:top-8
          ">
            <div className="
              flex
              items-center
              gap-3
              rounded-full
              border
              border-white/10
              bg-black/30
              px-5
              py-2.5
              backdrop-blur-xl
            ">
              <span className="
                h-2
                w-2
                animate-pulse
                rounded-full
                bg-cyan-400
                shadow-[0_0_12px_#00E5FF]
              " />

              <span className="
                text-[10px]
                font-black
                tracking-[.3em]
                text-white/75
                sm:text-xs
              ">
                GAME ON / GAME NET
              </span>
            </div>
          </div>
        )}

        {/* Intro */}

        <IntroScene progress={scrollYProgress} />

        {/* Story scenes: each one holds its text and its figure */}

        {SCENES.map((scene, index) => (
          <Scene
            key={scene.number}
            scene={scene}
            character={characters[index]}
            index={index}
            progress={scrollYProgress}
          />
        ))}

        {/* Progress Section */}

        <div className="
          absolute
          bottom-0
          left-0
          right-0
          z-50
          px-6
          pb-[max(1.25rem,env(safe-area-inset-bottom))]
          sm:px-10
          sm:pb-8
        ">
          <div className="
            mb-3
            flex
            items-center
            justify-between
          ">
            <span className="
              text-[9px]
              font-bold
              tracking-[.2em]
              text-white/40
              sm:text-[10px]
            ">
              {activeStep === 0
                ? 'WELCOME TO GAME NET'
                : 'SCROLL TO EXPLORE'}
            </span>

            <span className="
              font-mono
              text-xs
              text-white/60
            ">
              {activeStep === 0
                ? 'INTRO'
                : `${String(activeStep).padStart(2, '0')} / 04`}
            </span>
          </div>

          <div className="
            h-[2px]
            w-full
            overflow-hidden
            bg-white/10
          ">
            <motion.div
              className="
                h-full
                origin-left
                bg-cyan-400
              "
              style={{
                width: progressWidth,
                boxShadow: '0 0 12px #00E5FF',
              }}
            />
          </div>
        </div>

      </div>
    </section>
  );
}

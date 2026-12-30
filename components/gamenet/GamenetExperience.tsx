import React from 'react';
import type { GamenetContent } from '@/lib/gamenet/types';
import HeroSlider from './HeroSlider';
import NewsSection from './NewsSection';
import GamenetArcCarousel from './GamenetArcCarousel';
import TournamentsSection from './TournamentsSection';
import VideoGallery from './VideoGallery';
import FloatingParticles from '../landing/FloatingParticles';
import CharacterParallax from './CharacterParallax';

// content === null means the database could not be reached (see getGamenetContentSafe).
export default function GamenetPage({ content }: { content: GamenetContent | null }) {
  if (!content) {
    return (
      <p className="max-w-7xl mx-auto px-6 lg:px-20 py-40 text-center text-gray-400">
        محتوای این صفحه موقتاً در دسترس نیست. لطفاً کمی بعد دوباره تلاش کنید.
      </p>
    );
  }
  return (
    <div className='relative'>
      <CharacterParallax showTitle={false}/>
      <HeroSlider slides={content.slides} />
      <NewsSection newsList={content.news} />
      <GamenetArcCarousel games={content.games} />
      <TournamentsSection events={content.events} />
      <VideoGallery videos={content.videos} />
      <FloatingParticles  particleCount={200}/>
    </div>
  );
}

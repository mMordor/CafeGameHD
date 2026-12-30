'use client';

// A background clip that plays by itself, muted and in a loop, with NO controls and no way for the visitor to
// pause it (used by the hero slider and by the games carousel).
//   - no `controls`, clicks never reach it, the context menu is off, a pause (by the browser or a tap) is undone
//   - plays only while `active` is true (a slide / game that is not on screen is paused)
//   - people who asked their system for reduced motion get nothing here (the poster, drawn by the parent, shows)
// The source is a video file (<video>) or a YouTube embed address (an iframe with the player chrome switched
// off). It fills its parent (which must be `relative` or `absolute`) like `object-fit: cover`.
import React, { useEffect, useRef, useState } from 'react';
import { youtubeEmbedId } from '@/lib/gamenet/video';

export default function LoopingVideo({
  src, poster, active, eager = false,
}: { src: string; poster?: string; active: boolean; eager?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [reduced, setReduced] = useState(false);
  const youtubeId = youtubeEmbedId(src);

  useEffect(() => {
    setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (active && !reduced) v.play().catch(() => {}); // autoplay can still be refused (data saver): the poster stays
    else v.pause();
  }, [active, reduced]);

  if (reduced) return null;

  if (youtubeId) {
    if (!active) return null; // one YouTube player at a time
    const params = new URLSearchParams({
      autoplay: '1', mute: '1', loop: '1', playlist: youtubeId, controls: '0', disablekb: '1', fs: '0',
      modestbranding: '1', playsinline: '1', rel: '0', iv_load_policy: '3', cc_load_policy: '0',
    });
    return (
      // The frame is bigger than its box and cropped (cover). cqw/cqh = the size of this wrapper.
      <div className="pointer-events-none absolute inset-0 overflow-hidden [container-type:size]" aria-hidden="true">
        <iframe
          src={`${src}?${params}`}
          title=""
          tabIndex={-1}
          allow="autoplay; encrypted-media"
          referrerPolicy="strict-origin-when-cross-origin"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border-0"
          style={{ width: 'max(100%, calc(100cqh * 16 / 9))', height: 'max(100%, calc(100cqw * 9 / 16))' }}
        />
      </div>
    );
  }

  return (
    <video
      ref={ref}
      src={src}
      poster={poster || undefined}
      muted
      loop
      playsInline
      disablePictureInPicture
      disableRemotePlayback
      controlsList="nodownload noplaybackrate noremoteplayback nofullscreen"
      preload={eager ? 'auto' : 'metadata'}
      tabIndex={-1}
      aria-hidden="true"
      onContextMenu={(e) => e.preventDefault()}
      onPause={(e) => {
        const v = e.currentTarget;
        if (active && !v.ended && document.visibilityState === 'visible') v.play().catch(() => {});
      }}
      className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
    />
  );
}

// Hero background, three layers:
//   1. Aurora "club lights" — always on, zero bytes, looks good even with no events.
//   2. Live poster wall — real posters of tonight / upcoming events sliding by.
//   3. Video — only used when there aren't enough posters yet (e.g. very first days).
//      Swap the clip by replacing public/video/hero-bg.mp4 (dark, slow, ~5–10 s, < 2 MB).
import React, { useMemo } from 'react';
import type { AppEvent } from '../types';
import { tonightYMD } from '../lib/dates';

const MIN_POSTERS = 4;

export const HeroBackground: React.FC<{ events: AppEvent[]; loading: boolean }> = ({ events, loading }) => {
  const posters = useMemo(() => {
    const today = tonightYMD();
    const seen = new Set<string>();
    const list: string[] = [];
    const sorted = [...events]
      .filter((e) => e.date >= today && e.image && /^https?:/.test(e.image))
      .sort((a, b) => Number(!!b.isPromoted) - Number(!!a.isPromoted) || a.date.localeCompare(b.date));
    for (const e of sorted) {
      if (!seen.has(e.image)) {
        seen.add(e.image);
        list.push(e.image);
      }
      if (list.length >= 18) break;
    }
    return list;
  }, [events]);

  const showWall = posters.length >= MIN_POSTERS;
  const showVideo = !loading && !showWall;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {/* 1. Static glow — plain gradients, no blur filters or animation (fast on every phone) */}
      <div className="absolute inset-0 bg-night-bg bg-[radial-gradient(ellipse_60%_50%_at_10%_10%,rgba(255,61,127,.35),transparent),radial-gradient(ellipse_55%_50%_at_95%_25%,rgba(124,92,255,.35),transparent),radial-gradient(ellipse_50%_40%_at_45%_100%,rgba(255,138,91,.2),transparent)]" />

      {/* 2. Poster wall — static, one row of small posters */}
      {showWall && (
        <div className="absolute inset-0 animate-[fadeIn_.6s_ease-out_both]">
          <div className="absolute left-1/2 top-1/2 flex w-[160%] -translate-x-1/2 -translate-y-1/2 -rotate-[10deg] flex-wrap justify-center gap-4 opacity-40 md:w-[130%]">
            {posters.slice(0, 12).map((src, i) => (
              <img
                key={i}
                src={src}
                alt=""
                loading={i < 6 ? 'eager' : 'lazy'}
                decoding="async"
                className="aspect-[3/4] w-[110px] shrink-0 rounded-2xl object-cover md:w-[170px]"
              />
            ))}
          </div>
        </div>
      )}

      {/* 3. Video fallback */}
      {showVideo && (
        <video autoPlay muted loop playsInline preload="metadata" poster="/video/hero-poster.jpg" className="absolute inset-0 h-full w-full object-cover opacity-35">
          <source src="/video/hero-bg.mp4" type="video/mp4" />
        </video>
      )}

      {/* legibility */}
      <div className="absolute inset-0 bg-gradient-to-b from-night-bg/80 via-night-bg/45 to-night-bg" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_60%,rgba(7,6,13,.75),transparent_60%)]" />
    </div>
  );
};

// /31-dhjetor — të gjitha festat e natës së Vitit të Ri në një faqe: numërim mbrapsht, filtër sipas qytetit,
// "Dërgoja grupit" (WhatsApp/Share) dhe "Votoni me shokët". Vetëm eventet reale të publikuara nga lokalet.
import React, { useEffect, useMemo, useState } from 'react';
import type { AppEvent } from '../types';
import { setMeta } from '../lib/seo';
import { EventCard } from './EventCard';

export const NYE_DATE = '2026-12-31';
const MIDNIGHT = Date.parse('2027-01-01T00:00:00+01:00');
const URL_NYE = 'https://dalimsonte.com/31-dhjetor';

function useCountdown() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, MIDNIGHT - now);
  return { d: Math.floor(ms / 864e5), h: Math.floor(ms / 36e5) % 24, m: Math.floor(ms / 6e4) % 60, s: Math.floor(ms / 1e3) % 60, done: ms === 0 };
}

export const NyePage: React.FC<{
  events: AppEvent[]; savedIds: Set<string>; onOpen: (e: AppEvent) => void; onToggleSave: (e: AppEvent) => void;
  onVote: (seed?: AppEvent) => void; onHome: () => void;
}> = ({ events, savedIds, onOpen, onToggleSave, onVote, onHome }) => {
  const [city, setCity] = useState<string | null>(null);
  const cd = useCountdown();
  const nye = useMemo(
    () => events.filter((e) => e.date === NYE_DATE).sort((a, b) => Number(!!b.isPromoted) - Number(!!a.isPromoted) || (a.time || '99').localeCompare(b.time || '99')),
    [events]
  );
  const cities = useMemo(() => {
    const m = new Map<string, number>(); nye.forEach((e) => m.set(e.city, (m.get(e.city) || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [nye]);
  const list = city ? nye.filter((e) => e.city === city) : nye;
  useEffect(() => {
    setMeta({
      title: 'Ku dalim 31 dhjetor 2026? Të gjitha festat e Vitit të Ri në Shqipëri | Ku Dalim Sonte?',
      description: `${nye.length || 'Të gjitha'} festat e natës së Vitit të Ri në Tiranë, Durrës, Vlorë, Korçë, Shkodër e më shumë: artistët, ora, çmimi dhe rezervimi në WhatsApp.`,
      path: '/31-dhjetor',
    });
  }, [nye.length]);

  const share = async () => {
    const text = `🎆 Ku dalim 31 dhjetor? Të gjitha festat (${nye.length}) në një vend, me artistët dhe çmimet 👉 ${URL_NYE}`;
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    try { if (nav.share) { await nav.share({ title: 'Ku dalim 31 dhjetor?', text, url: URL_NYE }); return; } } catch { return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  const box = (n: number, l: string) => (
    <div className="flex min-w-[64px] flex-col items-center rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
      <span className="font-display text-3xl font-bold tabular-nums text-white">{String(n).padStart(2, '0')}</span>
      <span className="text-[11px] uppercase tracking-widest text-white/50">{l}</span>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl px-5 pb-32 pt-24">
      <button onClick={onHome} className="mb-6 text-sm text-white/60 hover:text-white">← Ku Dalim Sonte?</button>
      <p className="text-sm font-bold uppercase tracking-widest text-night-accent">Nata e Vitit të Ri · e enjte</p>
      <h1 className="mt-2 font-display text-4xl font-bold leading-tight text-white md:text-6xl">Ku dalim 31 dhjetor? 🎆</h1>
      <p className="mt-3 max-w-2xl text-white/70">
        {nye.length} festa në {cities.length} qytete, të publikuara nga vetë lokalet: artistët, ora, çmimi dhe rezervimi me një mesazh.
      </p>
      {!cd.done && (
        <div className="mt-6 flex gap-2">{box(cd.d, 'ditë')}{box(cd.h, 'orë')}{box(cd.m, 'min')}{box(cd.s, 'sek')}</div>
      )}
      <div className="mt-6 flex flex-wrap gap-2">
        <button onClick={() => setCity(null)} className={`chip ${!city ? 'border-night-accent bg-night-accent/20 text-white' : ''}`}>Të gjitha · {nye.length}</button>
        {cities.map(([c, n]) => (
          <button key={c} onClick={() => setCity(c)} className={`chip ${city === c ? 'border-night-accent bg-night-accent/20 text-white' : ''}`}>{c} · {n}</button>
        ))}
      </div>
      <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((e, i) => (
          <EventCard key={e.id} event={e} index={i} saved={savedIds.has(e.id)} onOpen={onOpen} onToggleSave={onToggleSave} />
        ))}
      </div>
      {!nye.length && <p className="mt-10 text-white/60">Festat po ngarkohen…</p>}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-night-bg/90 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-xl gap-2">
          <button onClick={share} className="btn-primary flex-1 justify-center">📲 Dërgoja grupit</button>
          <button onClick={() => onVote(list[0])} className="btn-ghost flex-1 justify-center">🗳️ Votoni me shokët</button>
        </div>
      </div>
    </div>
  );
};

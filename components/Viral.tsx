// Kuizi "Çfarë tipi nate je?" dhe "Wrapped 2026: viti yt i natës" — rezultati del si kartë 1080×1920
// gati për story (Web Share me skedar, ose shkarkim). Të dyja të çojnë te eventet e vërteta të faqes.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AppEvent } from '../types';
import { tonightYMD, relativeLabel } from '../lib/dates';
import { useI18n } from '../lib/i18n';
import { setMeta } from '../lib/seo';
import { splitArtists } from '../lib/text';
import { FALLBACK_IMAGE } from './EventCard';
import { burstConfetti } from './ui';

type TypeKey = 'techno' | 'vip' | 'live' | 'hiphop' | 'lounge' | 'latino';
export const NIGHT_TYPES: Record<TypeKey, { emoji: string; name: string; desc: string; cats: string[]; grad: [string, string] }> = {
  techno: { emoji: '🎧', name: 'Techno i Bllokut', desc: 'Ti nuk vjen për të ndenjur. Vjen për bass-in, dritat dhe 3 orë pa parë telefonin.', cats: ['Techno/House'], grad: ['#0f172a', '#6d28d9'] },
  vip: { emoji: '🍾', name: 'Mbreti i Tavolinës VIP', desc: 'Tavolina, shampanja, këngëtari live dhe dedikimet. Ti nuk del: ti bën hyrje.', cats: ['Albanian'], grad: ['#3b0a1e', '#d97706'] },
  live: { emoji: '🎸', name: 'Shpirt Live', desc: 'Për ty nata nis kur ndizet amplifikatori. Zë i vërtetë, jo playback.', cats: ['Live Music', 'Rock'], grad: ['#1c1917', '#dc2626'] },
  hiphop: { emoji: '🎤', name: 'Hip Hop-ist i Natës', desc: 'Çdo varg e di përmendësh dhe festën e nis ti. Afterparty? Gjithmonë po.', cats: ['Hip Hop / R&B'], grad: ['#111827', '#059669'] },
  lounge: { emoji: '🍸', name: 'Elegant i Lounge-it', desc: 'Koktej i mirë, muzikë e butë, biseda që zgjasin. Klasi nuk bërtet.', cats: ['Chill / Lounge'], grad: ['#0c1a2b', '#0891b2'] },
  latino: { emoji: '💃', name: 'Zjarri Latino', desc: 'Me reggaeton-in e parë je në pistë para të gjithëve. Ritmi s’të lë të rrish.', cats: ['Latino', 'Karaoke', 'Beach Party'], grad: ['#2a0a2e', '#ec4899'] },
};

const QUESTIONS: { q: string; a: [string, TypeKey][] }[] = [
  { q: 'Ora 2 e natës. Ku je?', a: [['Para DJ-t, me sytë mbyllur', 'techno'], ['Në tavolinë, duke porositur edhe një shishe', 'vip'], ['Para skenës, duke kënduar me zë', 'live'], ['Në pistë. Nuk ndalem.', 'latino']] },
  { q: 'Kënga që të ngre nga karrigia:', a: [['Një drop techno 6 minutësh', 'techno'], ['Një këngë popullore me dedikim', 'vip'], ['Një hit rap që e di përmendësh', 'hiphop'], ['Diçka chill me saksofon', 'lounge']] },
  { q: 'Me kë del zakonisht?', a: [['Me gjithë grupin, 10 veta', 'vip'], ['Me 2–3 shokët më të ngushtë', 'lounge'], ['Vetëm, shokët i gjej atje', 'techno'], ['Me këdo që do të kërcejë', 'latino']] },
  { q: 'Veshja jote për sonte:', a: [['E zezë nga koka te këmbët', 'techno'], ['Elegant, si për dasmë', 'vip'], ['Atlete dhe hoodie', 'hiphop'], ['Xhaketë lëkure', 'live']] },
  { q: 'Ora 6 e mëngjesit:', a: [['Afterparty te dikush në shtëpi', 'hiphop'], ['Byrek me kos, si gjithmonë', 'live'], ['Në gjumë që në orën 2', 'lounge'], ['Ende duke kërcyer', 'latino']] },
];

// ---------- karta për story ----------
function wrapLines(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const words = text.split(' '); const lines: string[] = []; let cur = '';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (ctx.measureText(t).width > max && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
const FONT = '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif';

function storyBase(grad: [string, string]) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 1080, 1920); g.addColorStop(0, grad[0]); g.addColorStop(1, grad[1]);
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1920);
  // drita të buta
  for (let i = 0; i < 26; i++) {
    const r = 30 + ((i * 53) % 90), px = (i * 389) % 1080, py = (i * 677) % 1920;
    const rg = x.createRadialGradient(px, py, 0, px, py, r); rg.addColorStop(0, 'rgba(255,255,255,0.16)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = rg; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  x.textAlign = 'center'; x.fillStyle = '#fff';
  return { c, x };
}
function footer(x: CanvasRenderingContext2D, text: string) {
  x.font = `800 46px ${FONT}`; const w = x.measureText(text).width + 90;
  x.fillStyle = 'rgba(255,255,255,0.96)'; roundRect(x, 540 - w / 2, 1690, w, 110, 55); x.fill();
  x.fillStyle = '#111'; x.fillText(text, 540, 1762);
}
function roundRect(x: CanvasRenderingContext2D, X: number, Y: number, w: number, h: number, r: number) {
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
}

export function quizCard(k: TypeKey) {
  const T = NIGHT_TYPES[k]; const { c, x } = storyBase(T.grad);
  x.font = `700 40px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.8)'; x.fillText('ÇFARË TIPI NATE JE?', 540, 250);
  x.font = `340px ${FONT}`; x.fillText(T.emoji, 540, 720);
  x.fillStyle = '#fff'; x.font = `900 110px ${FONT}`;
  const nl = wrapLines(x, T.name, 940); nl.forEach((l, i) => x.fillText(l, 540, 960 + i * 120));
  x.font = `500 50px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.88)';
  wrapLines(x, T.desc, 900).forEach((l, i) => x.fillText(l, 540, 1000 + nl.length * 120 + 40 + i * 68));
  x.font = `700 40px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.75)'; x.fillText('Bëje edhe ti 👇', 540, 1640);
  footer(x, 'dalimsonte.com/kuiz');
  return c;
}

export function wrappedCard(d: { nights: number; venue: string; artist: string; title: string; type: TypeKey }) {
  const T = NIGHT_TYPES[d.type]; const { c, x } = storyBase(T.grad);
  x.font = `800 44px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillText('WRAPPED 2026 · VITI YT I NATËS', 540, 220);
  x.font = `900 330px ${FONT}`; x.fillStyle = '#fff'; x.fillText(String(d.nights), 540, 590);
  x.font = `700 56px ${FONT}`; x.fillText(d.nights === 1 ? 'natë jashtë' : 'net jashtë', 540, 680);
  const row = (label: string, val: string, y: number) => {
    x.fillStyle = 'rgba(0,0,0,0.28)'; roundRect(x, 90, y, 900, 190, 40); x.fill();
    x.font = `700 36px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.7)'; x.fillText(label, 540, y + 66);
    x.font = `900 64px ${FONT}`; x.fillStyle = '#fff';
    let v = val; while (x.measureText(v).width > 840 && v.length > 4) v = v.slice(0, -2);
    x.fillText(v === val ? v : `${v}…`, 540, y + 148);
  };
  row('LOKALI YT #1', d.venue || '—', 780);
  row('ARTISTI YT I VITIT', d.artist || '—', 1000);
  row('VIBE-I YT', `${T.emoji} ${T.name}`, 1220);
  x.font = `900 64px ${FONT}`; x.fillStyle = '#fff';
  wrapLines(x, d.title, 940).forEach((l, i) => x.fillText(l, 540, 1500 + i * 74));
  x.font = `700 40px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.75)'; x.fillText('Bëje tëndin 👇', 540, 1640);
  footer(x, 'dalimsonte.com/wrapped');
  return c;
}

async function shareCanvas(c: HTMLCanvasElement, name: string, text: string) {
  const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/png'));
  if (!blob) return 'error';
  const file = new File([blob], name, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  try {
    if (nav.canShare && nav.canShare({ files: [file] })) { await nav.share({ files: [file], text }); return 'shared'; }
  } catch (e) { if ((e as Error).name === 'AbortError') return 'aborted'; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}

const Preview: React.FC<{ canvas: HTMLCanvasElement | null }> = ({ canvas }) => {
  const [src, setSrc] = useState('');
  useEffect(() => { if (canvas) setSrc(canvas.toDataURL('image/png')); }, [canvas]);
  return src ? <img src={src} alt="" className="mx-auto w-full max-w-[300px] rounded-3xl shadow-2xl shadow-black/60 ring-1 ring-white/10" /> : null;
};

const EventMini: React.FC<{ e: AppEvent; onOpen: (e: AppEvent) => void }> = ({ e, onOpen }) => {
  const { lang } = useI18n();
  return (
    <button onClick={() => onOpen(e)} className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-2 text-left transition hover:bg-white/10">
      <img src={e.image || FALLBACK_IMAGE} alt="" className="h-16 w-16 flex-none rounded-xl object-cover" loading="lazy" />
      <span className="min-w-0">
        <span className="block truncate font-bold text-white">{e.name}</span>
        <span className="block truncate text-sm text-white/60">{e.venue} · {e.city} · {relativeLabel(e.date, lang)}{e.time ? ` · ${e.time.slice(0, 5)}` : ''}</span>
      </span>
    </button>
  );
};

function matchEvents(events: AppEvent[], k: TypeKey) {
  const today = tonightYMD(); const cats = NIGHT_TYPES[k].cats;
  const up = events.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
  const m = up.filter((e) => cats.includes(e.type));
  return (m.length >= 3 ? m : [...m, ...up.filter((e) => !m.includes(e))]).slice(0, 5);
}

// ---------------------------------------------------------------------------
export const QuizPage: React.FC<{ events: AppEvent[]; onOpen: (e: AppEvent) => void; onHome: () => void; notify: (m: string) => void }> = ({ events, onOpen, onHome, notify }) => {
  const [step, setStep] = useState(0);
  const [score, setScore] = useState<Record<TypeKey, number>>({ techno: 0, vip: 0, live: 0, hiphop: 0, lounge: 0, latino: 0 });
  const [result, setResult] = useState<TypeKey | null>(null);
  const [card, setCard] = useState<HTMLCanvasElement | null>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { setMeta({ title: 'Çfarë tipi nate je? Kuizi i natës | Ku Dalim Sonte?', description: '5 pyetje dhe mëson çfarë tipi nate je, pastaj eventet e sotme që të përshtaten. Ndaje rezultatin në story!', path: '/kuiz' }); }, []);

  const answer = (k: TypeKey, ev: React.MouseEvent) => {
    const s = { ...score, [k]: score[k] + 1 }; setScore(s);
    if (step + 1 < QUESTIONS.length) { setStep(step + 1); return; }
    const best = (Object.keys(s) as TypeKey[]).reduce((a, b) => (s[b] > s[a] ? b : a));
    setResult(best); setCard(quizCard(best)); burstConfetti(ev.clientX, ev.clientY);
    top.current?.scrollIntoView({ behavior: 'smooth' });
  };
  const restart = () => { setStep(0); setResult(null); setCard(null); setScore({ techno: 0, vip: 0, live: 0, hiphop: 0, lounge: 0, latino: 0 }); };
  const share = async () => {
    if (!card || !result) return;
    const r = await shareCanvas(card, 'tipi-im-i-nates.png', `Unë jam "${NIGHT_TYPES[result].name}" ${NIGHT_TYPES[result].emoji} Po ti? dalimsonte.com/kuiz`);
    if (r === 'downloaded') notify('Fotoja u shkarkua: hidhe në story 📲');
  };
  const T = result ? NIGHT_TYPES[result] : null;
  const matches = useMemo(() => (result ? matchEvents(events, result) : []), [events, result]);

  return (
    <div ref={top} className="mx-auto max-w-xl scroll-mt-20 px-5 pb-28 pt-24">
      <button onClick={onHome} className="mb-6 text-sm text-white/60 hover:text-white">← Ku Dalim Sonte?</button>
      {!T ? (
        <>
          <p className="text-sm font-bold uppercase tracking-widest text-night-accent">Kuizi i natës · {step + 1}/{QUESTIONS.length}</p>
          <h1 className="mt-2 font-display text-4xl font-bold text-white">Çfarë tipi nate je?</h1>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-night-accent to-night-accent2 transition-all" style={{ width: `${(step / QUESTIONS.length) * 100}%` }} /></div>
          <h2 className="mt-10 text-2xl font-bold text-white">{QUESTIONS[step].q}</h2>
          <div className="mt-5 grid gap-3">
            {QUESTIONS[step].a.map(([txt, k]) => (
              <button key={txt} onClick={(e) => answer(k, e)} className="rounded-2xl border border-white/10 bg-white/5 px-5 py-4 text-left text-lg font-semibold text-white transition hover:border-night-accent/60 hover:bg-white/10 active:scale-[0.98]">{txt}</button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="text-center text-sm font-bold uppercase tracking-widest text-night-accent">Ti je…</p>
          <h1 className="mt-2 text-center font-display text-4xl font-bold text-white">{T.emoji} {T.name}</h1>
          <p className="mx-auto mt-3 max-w-md text-center text-white/70">{T.desc}</p>
          <div className="mt-6"><Preview canvas={card} /></div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <button onClick={share} className="btn-primary justify-center">📲 Ndaje në story</button>
            <button onClick={restart} className="btn-ghost justify-center">↻ Provo përsëri</button>
          </div>
          <h2 className="mt-10 text-xl font-bold text-white">Eventet për tipin tënd</h2>
          <div className="mt-3 grid gap-2">{matches.map((e) => <EventMini key={e.id} e={e} onOpen={onOpen} />)}</div>
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
function wrappedTitle(n: number) {
  if (n >= 100) return 'Legjenda e Natës 👑';
  if (n >= 50) return 'Mbreti i Fundjavës 🔥';
  if (n >= 20) return 'Rregulltar i Bllokut 🌙';
  if (n >= 5) return 'Del vetëm kur ia vlen 😎';
  return 'Divanisti i Vitit 🛋️ (2027 ndryshon gjithçka)';
}

export const WrappedPage: React.FC<{ events: AppEvent[]; onHome: () => void; notify: (m: string) => void }> = ({ events, onHome, notify }) => {
  const [nights, setNights] = useState(24);
  const [venue, setVenue] = useState('');
  const [artist, setArtist] = useState('');
  const [type, setType] = useState<TypeKey>('vip');
  const [card, setCard] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => { setMeta({ title: 'Wrapped 2026: viti yt i natës | Ku Dalim Sonte?', description: 'Sa net dole, lokali yt #1, artisti yt i vitit. Krijo kartën tënde Wrapped 2026 dhe ndaje në story.', path: '/wrapped' }); }, []);

  const venues = useMemo(() => {
    const m = new Map<string, number>(); events.forEach((e) => e.venue && m.set(e.venue, (m.get(e.venue) || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v).slice(0, 14);
  }, [events]);
  const artists = useMemo(() => {
    const m = new Map<string, number>(); events.forEach((e) => splitArtists(e.artists).forEach((a) => a.length > 2 && m.set(a, (m.get(a) || 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v).slice(0, 14);
  }, [events]);

  const make = (ev: React.MouseEvent) => {
    setCard(wrappedCard({ nights, venue: venue.trim(), artist: artist.trim(), title: wrappedTitle(nights), type }));
    burstConfetti(ev.clientX, ev.clientY);
    setTimeout(() => document.getElementById('wrapped-card')?.scrollIntoView({ behavior: 'smooth' }), 50);
  };
  const share = async () => {
    if (!card) return;
    const r = await shareCanvas(card, 'wrapped-2026-nata.png', `Viti im i natës 2026: ${nights} net jashtë 🌙 Bëje tëndin: dalimsonte.com/wrapped`);
    if (r === 'downloaded') notify('Fotoja u shkarkua: hidhe në story 📲');
  };
  const chip = (on: boolean) => `chip ${on ? 'border-night-accent bg-night-accent/20 text-white' : ''}`;

  return (
    <div className="mx-auto max-w-xl px-5 pb-28 pt-24">
      <button onClick={onHome} className="mb-6 text-sm text-white/60 hover:text-white">← Ku Dalim Sonte?</button>
      <p className="text-sm font-bold uppercase tracking-widest text-night-accent">Wrapped 2026</p>
      <h1 className="mt-2 font-display text-4xl font-bold text-white">Viti yt i natës</h1>
      <p className="mt-2 text-white/70">4 pyetje, 20 sekonda. Del karta jote për story.</p>

      <h2 className="mt-8 font-bold text-white">1. Sa net ke dalë këtë vit? <span className="text-night-accent">{nights}</span></h2>
      <input type="range" min={0} max={200} value={nights} onChange={(e) => setNights(+e.target.value)} className="mt-3 w-full accent-pink-500" />
      <p className="text-sm text-white/50">{wrappedTitle(nights)}</p>

      <h2 className="mt-8 font-bold text-white">2. Lokali yt #1</h2>
      <div className="mt-3 flex flex-wrap gap-2">{venues.map((v) => <button key={v} onClick={() => setVenue(v)} className={chip(venue === v)}>{v}</button>)}</div>
      <input value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={40} placeholder="…ose shkruaje vetë" className="mt-3 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white placeholder:text-white/40" />

      <h2 className="mt-8 font-bold text-white">3. Artisti yt i vitit</h2>
      <div className="mt-3 flex flex-wrap gap-2">{artists.map((a) => <button key={a} onClick={() => setArtist(a)} className={chip(artist === a)}>{a}</button>)}</div>
      <input value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={40} placeholder="…ose shkruaje vetë" className="mt-3 w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white placeholder:text-white/40" />

      <h2 className="mt-8 font-bold text-white">4. Vibe-i yt</h2>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(Object.keys(NIGHT_TYPES) as TypeKey[]).map((k) => (
          <button key={k} onClick={() => setType(k)} className={`rounded-2xl border px-3 py-3 text-left text-sm font-semibold text-white transition ${type === k ? 'border-night-accent bg-night-accent/20' : 'border-white/10 bg-white/5'}`}>{NIGHT_TYPES[k].emoji} {NIGHT_TYPES[k].name}</button>
        ))}
      </div>
      <button onClick={make} className="btn-primary mt-8 w-full justify-center text-lg">✨ Krijo kartën time</button>
      <a href="/kuiz" className="mt-3 block text-center text-sm text-white/60 underline">Nuk e di vibe-in tënd? Bëj kuizin</a>

      {card && (
        <div id="wrapped-card" className="mt-10 scroll-mt-20">
          <Preview canvas={card} />
          <button onClick={share} className="btn-primary mt-6 w-full justify-center">📲 Ndaje në story</button>
        </div>
      )}
    </div>
  );
};

// Shirit në faqen kryesore
export const ViralStrip: React.FC<{ onVote: () => void }> = ({ onVote }) => (
  <>
  {Date.now() < Date.parse('2027-01-01T06:00:00+01:00') && (
    <a href="/31-dhjetor" className="mt-6 flex max-w-xl items-center justify-between gap-3 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-amber-500/20 via-pink-500/20 to-violet-500/20 px-4 py-3 font-bold text-white transition hover:brightness-125 active:scale-[0.98] animate-fade-in-up">
      <span>🎆 Ku dalim 31 dhjetor? Të gjitha festat</span><span aria-hidden>→</span>
    </a>
  )}
  <div className="mt-3 grid max-w-xl grid-cols-3 gap-2 animate-fade-in-up [animation-delay:200ms]">
    {[
      { href: '/kuiz', e: '🧠', t: 'Çfarë tipi nate je?' },
      { href: '/wrapped', e: '🎁', t: 'Wrapped 2026' },
      { href: '', e: '🗳️', t: 'Votoni me shokët' },
    ].map((x) => {
      const cls = 'flex flex-col items-start gap-1 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-left text-sm font-bold text-white backdrop-blur transition hover:bg-white/10 active:scale-95';
      const inner = (<><span className="text-2xl">{x.e}</span><span className="leading-tight">{x.t}</span></>);
      return x.href ? <a key={x.t} href={x.href} className={cls}>{inner}</a> : <button key={x.t} onClick={() => onVote()} className={cls}>{inner}</button>;
    })}
  </div>
  </>
);

// ---------------------------------------------------------------------------
// "Termometri i natës": story me eventet e sotme të renditura sipas interesit real në faqe
// (shikime + klikime rezervimi + "po shkoj"). Përdoret nga paneli i adminit.
export function thermoCard(events: AppEvent[], city = 'Tirana') {
  const today = tonightYMD();
  const rows = events
    .filter((e) => e.date === today)
    .map((e) => ({ e, s: (e.views || 0) + 3 * (e.clicks || 0) + 2 * (e.going || 0) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 6);
  const { c, x } = storyBase(['#12021f', '#be185d']);
  x.font = `800 44px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillText('TERMOMETRI I NATËS · LIVE', 540, 210);
  x.font = `900 104px ${FONT}`; x.fillStyle = '#fff';
  wrapLines(x, `Ku po zien sonte ${city}?`, 960).forEach((l, i) => x.fillText(l, 540, 340 + i * 112));
  const max = Math.max(1, ...rows.map((r) => r.s));
  rows.forEach(({ e, s }, i) => {
    const y = 600 + i * 168;
    x.fillStyle = i === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.28)'; roundRect(x, 70, y, 940, 140, 36); x.fill();
    x.textAlign = 'left'; x.fillStyle = '#fff'; x.font = `900 60px ${FONT}`; x.fillText(String(i + 1), 110, y + 92);
    x.font = `800 48px ${FONT}`;
    let v = e.venue; while (x.measureText(v).width > 560 && v.length > 4) v = v.slice(0, -2);
    x.fillText(v, 200, y + 66);
    x.font = `500 32px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.75)';
    let n = e.artists || e.name; while (x.measureText(n).width > 560 && n.length > 4) n = n.slice(0, -2);
    x.fillText(n, 200, y + 112);
    x.textAlign = 'right'; x.font = `56px ${FONT}`;
    x.fillText('🔥'.repeat(Math.max(1, Math.round((s / max) * 3))), 980, y + 92);
    x.textAlign = 'center';
  });
  if (!rows.length) { x.font = `700 50px ${FONT}`; x.fillText('Sonte s’ka ende evente.', 540, 900); }
  x.font = `700 40px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.75)'; x.fillText('Sipas interesit live në faqe 👇', 540, 1640);
  footer(x, 'dalimsonte.com');
  return c;
}
export async function downloadThermo(events: AppEvent[]) {
  return shareCanvas(thermoCard(events), `termometri-${tonightYMD()}.png`, 'Ku po zien sonte? 🔥 dalimsonte.com');
}

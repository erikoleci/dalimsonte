import React, { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';

// "📲 Shkarko aplikacionin": faqja instalohet si aplikacion (PWA) në ekranin e telefonit.
// Android/Chrome: dritarja e vetë Chrome-it. iPhone: Safari s'e lejon me buton, prandaj
// tregojmë hapat (Share → Add to Home Screen). Brenda Instagram/TikTok/Facebook s'mund
// të instalohet, prandaj tregojmë si ta hapin në shfletues.

type Mode = 'native' | 'ios' | 'inapp' | 'android' | 'desktop';
const DISMISS_KEY = 'kd_install_dismissed';

function detect(hasPrompt: boolean): Mode {
  const ua = navigator.userAgent || '';
  if (/Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|BytedanceWebview|Snapchat|Line\//i.test(ua)) return 'inapp';
  if (hasPrompt) return 'native';
  const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;

const T = {
  sq: {
    pill: 'Shkarko aplikacionin',
    pillSub: 'Falas · pa App Store · 1 sekondë',
    title: 'Ku Dalim Sonte? në telefon',
    lead: 'Hape me një prekje nga ekrani, si çdo aplikacion. Falas dhe pa zënë vend.',
    ios: ['Shtyp butonin Share', 'poshtë në Safari (katrori me shigjetë ⬆️)', 'Zgjidh "Add to Home Screen"', '(ose "Shto në ekranin bazë") — mund të duhet të lëvizësh poshtë', 'Shtyp "Add"', 'Gati! Ikona del në ekran.'],
    iosChrome: 'Në Chrome për iPhone: shtyp ⬆️ lart djathtas te adresa, pastaj "Add to Home Screen".',
    android: ['Shtyp ⋮', 'lart djathtas në Chrome', 'Zgjidh "Install app"', 'ose "Add to Home screen" / "Shto në ekranin bazë"', 'Shtyp "Install"', 'Gati! Ikona del në ekran.'],
    inapp: ['Shtyp ⋯ ose ⋮', 'lart djathtas në këtë faqe', 'Zgjidh "Open in browser"', '(ose "Hap në Safari / Chrome")', 'Pastaj shtyp sërish 📲', 'dhe aplikacioni instalohet.'],
    desktop: 'Në kompjuter: shtyp ikonën e instalimit ⊕ në fund të shiritit të adresës në Chrome ose Edge.',
    copy: 'Kopjo linkun',
    copied: 'U kopjua ✓',
    ok: 'Në rregull',
    later: 'Më vonë',
  },
  en: {
    pill: 'Get the app',
    pillSub: 'Free · no App Store · 1 second',
    title: 'Ku Dalim Sonte? on your phone',
    lead: 'Open it with one tap from your home screen, like any app. Free and tiny.',
    ios: ['Tap the Share button', 'at the bottom of Safari (square with arrow ⬆️)', 'Choose "Add to Home Screen"', '— you may need to scroll down', 'Tap "Add"', 'Done! The icon is on your screen.'],
    iosChrome: 'In Chrome on iPhone: tap ⬆️ next to the address bar, then "Add to Home Screen".',
    android: ['Tap ⋮', 'top right in Chrome', 'Choose "Install app"', 'or "Add to Home screen"', 'Tap "Install"', 'Done! The icon is on your screen.'],
    inapp: ['Tap ⋯ or ⋮', 'top right of this page', 'Choose "Open in browser"', '(Safari or Chrome)', 'Then tap 📲 again', 'and the app installs.'],
    desktop: 'On a computer: click the install icon ⊕ at the end of the address bar in Chrome or Edge.',
    copy: 'Copy link',
    copied: 'Copied ✓',
    ok: 'Got it',
    later: 'Later',
  },
};

export const InstallApp: React.FC<{ installPrompt: any; onInstall: () => void; hidden?: boolean }> = ({ installPrompt, onInstall, hidden }) => {
  const { lang } = useI18n();
  const tx = T[lang === 'en' ? 'en' : 'sq'];
  const [installed, setInstalled] = useState(false);
  const [showPill, setShowPill] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isStandalone()) return setInstalled(true);
    const onInstalled = () => { setInstalled(true); setSheet(false); };
    window.addEventListener('appinstalled', onInstalled);
    // Butoni nga fundi del pas pak sekondash; nëse e mbyll, s'del sërish për 5 ditë.
    let recent = false;
    try { recent = Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < 5 * 86400_000; } catch {}
    const timer = recent ? undefined : window.setTimeout(() => setShowPill(true), 5000);
    // Lidhje e drejtpërdrejtë: dalimsonte.com/?app hap menjëherë udhëzimet.
    if (/[?&]app\b/.test(location.search)) setSheet(true);
    const open = () => setSheet(true);
    window.addEventListener('kd-install', open);
    return () => { window.removeEventListener('appinstalled', onInstalled); window.removeEventListener('kd-install', open); clearTimeout(timer); };
  }, []);

  if (installed) return null;
  const mode = detect(!!installPrompt);
  const mobile = mode !== 'desktop';

  const start = () => {
    if (mode === 'native') onInstall();
    else setSheet(true);
  };
  const dismiss = () => {
    setShowPill(false);
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
  };
  const copyLink = async () => {
    try { await navigator.clipboard.writeText('https://dalimsonte.com/?app'); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
  };

  const steps = mode === 'ios' ? tx.ios : mode === 'inapp' ? tx.inapp : tx.android;
  const iosChrome = mode === 'ios' && /CriOS/i.test(navigator.userAgent);

  return (
    <>
      {mobile && showPill && !hidden && !sheet && (
        <div className="fixed bottom-6 left-4 right-[88px] z-40 mx-auto max-w-sm animate-[kdUp_.45s_ease-out] md:hidden">
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-night-bg/90 p-2 pr-1.5 shadow-[0_10px_40px_rgba(236,72,153,.35)] backdrop-blur-xl">
            <button onClick={start} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
              <img src="/icon-96.png" alt="" width="40" height="40" className="h-10 w-10 shrink-0 rounded-xl" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-white">📲 {tx.pill}</span>
                <span className="block truncate text-[11px] text-night-muted">{tx.pillSub}</span>
              </span>
            </button>
            <button onClick={dismiss} aria-label={tx.later} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-night-muted hover:bg-white/10 hover:text-white">✕</button>
          </div>
        </div>
      )}

      {sheet && (
        <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center" onClick={() => setSheet(false)}>
          <div
            className="w-full max-w-md animate-[kdUp_.35s_ease-out] rounded-t-3xl border border-white/10 bg-night-bg p-6 pb-8 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={tx.title}
          >
            <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
            <div className="flex items-center gap-3">
              <img src="/icon-192.png" alt="" width="56" height="56" className="h-14 w-14 rounded-2xl shadow-[0_0_30px_rgba(236,72,153,.45)]" />
              <div>
                <h2 className="font-display text-lg font-bold leading-tight text-white">{tx.title}</h2>
                <p className="mt-0.5 text-[13px] leading-snug text-night-muted">{tx.lead}</p>
              </div>
            </div>
            {mode === 'desktop' ? (
              <p className="mt-5 rounded-2xl bg-white/[0.05] p-4 text-sm text-white">{tx.desktop}</p>
            ) : (
              <ol className="mt-5 space-y-3">
                {[0, 2, 4].map((i, n) => (
                  <li key={i} className="flex gap-3 rounded-2xl bg-white/[0.05] p-3.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-night-accent text-sm font-bold text-white">{n + 1}</span>
                    <span className="text-sm leading-snug">
                      <span className="font-semibold text-white">{steps[i]}</span>{' '}
                      <span className="text-night-muted">{steps[i + 1]}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {iosChrome && <p className="mt-3 text-xs text-night-muted">{tx.iosChrome}</p>}
            <div className="mt-5 flex gap-2">
              {mode === 'inapp' && (
                <button onClick={copyLink} className="flex-1 rounded-full border border-white/15 py-3 text-sm font-bold text-white">{copied ? tx.copied : tx.copy}</button>
              )}
              <button onClick={() => setSheet(false)} className="flex-1 rounded-full bg-white py-3 text-sm font-bold text-night-bg">{tx.ok}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

// Butoni në menu (edhe në celular): hap instalimin direkt ose udhëzimet.
export const openInstall = () => window.dispatchEvent(new Event('kd-install'));

// Numërim vizitash nga shfletuesi (pa cookies). Dërgohet vetëm kur faqja hapet vërtet
// në një shfletues, me JavaScript, dhe është e dukshme. Robotët që thjesht shkarkojnë
// HTML-në nuk numërohen. Pronari (admini / importi) nuk numërohet.

const NO_TRACK = 'kd_no_track';

export function markOwner() {
  try { localStorage.setItem(NO_TRACK, '1'); } catch {}
}

function isOwner(): boolean {
  try {
    if (localStorage.getItem(NO_TRACK) || localStorage.getItem('kd_import_token')) return true;
    if (sessionStorage.getItem('kudalim_admin_token') || sessionStorage.getItem('kd_admin_token')) return true;
    if (new URLSearchParams(location.search).has('notrack')) { markOwner(); return true; }
  } catch {}
  return false;
}

function pageKey(): string {
  const u = new URL(location.href);
  return u.searchParams.get('event') || u.pathname.startsWith('/event/') ? '/ (event)' : u.pathname;
}

let last = '';
let firstSent = false;

function send() {
  if (navigator.webdriver || isOwner()) return;
  const p = pageKey();
  if (p === last) return;
  last = p;
  const body = JSON.stringify({
    p,
    r: firstSent ? '' : document.referrer,
    u: firstSent ? '' : new URL(location.href).searchParams.get('utm_source') || '',
    n: firstSent ? 0 : 1,
    w: screen.width,
  });
  firstSent = true;
  try {
    if (!navigator.sendBeacon?.('/api/hit', new Blob([body], { type: 'text/plain' }))) {
      fetch('/api/hit', { method: 'POST', body, keepalive: true }).catch(() => {});
    }
  } catch {}
}

export function startTracking() {
  if (typeof window === 'undefined') return;
  const start = () => setTimeout(send, 1500);
  if (document.visibilityState === 'visible') start();
  else {
    const onVis = () => {
      if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', onVis); start(); }
    };
    document.addEventListener('visibilitychange', onVis);
  }
  // Ndryshimet e faqes brenda aplikacionit
  for (const fn of ['pushState', 'replaceState'] as const) {
    const orig = history[fn].bind(history);
    history[fn] = ((...args: Parameters<History['pushState']>) => {
      orig(...args);
      if (firstSent) setTimeout(send, 300);
    }) as History['pushState'];
  }
  window.addEventListener('popstate', () => { if (firstSent) setTimeout(send, 300); });
}

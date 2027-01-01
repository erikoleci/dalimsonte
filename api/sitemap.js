// ============ /sitemap.xml ============
// Gjenerohet në çdo kërkesë nga databaza (cache 15 min), ndaj eventet e reja/ndryshuara/përfunduara
// pasqyrohen vetë. Përmban VETËM URL kanonike që kthejnë 200 dhe janë të indeksueshme:
//  - faqja kryesore, /en, qytetet aktive (sq + en)
//  - çdo event i aprovuar nga sot e tutje (/event/<slug>-<id8>), me posterin si <image:image>
//  - lokalet dhe artistët që kanë faqe publike me evente (artisti: kryesor i një eventi ose ≥ 2 evente)
//  - udhëzuesit statikë dhe kuizi (faqe me përmbajtje të vërtetë në HTML)
// <lastmod> = ndryshimi real i përmbajtjes (updated_at, ose created_at nëse kolona s'ekziston ende).
// Nuk përdoren changefreq/priority: Google i injoron.
import { restBase } from './_lib/security.js';
import { CITIES, SITE_URL as DEFAULT_SITE_URL, citySlug } from '../shared/constants.js';
import { splitArtists } from '../shared/concierge-text.js';
import { eventPath, venueSlug, artistSlug } from '../shared/slug.js';

const SITE_URL = (process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
const ANON = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_KEY || 'sb_publishable_JhQVaiJFTKfWGUdVd_u7rw_Q91S5QcO';
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

// Faqe statike me përmbajtje reale (data e ndryshimit të fundit të skedarit nuk dihet në runtime → pa lastmod).
const STATIC = ['/guide/tirana.html', '/guide/saranda.html', '/guide/ksamil.html', '/guida/tirana.html', '/guida/saranda.html', '/guida/ksamil.html', '/kuiz'];

async function loadEvents(since) {
  const base = `${restBase()}/events?status=eq.approved&date=gte.${since}&order=date.asc&limit=5000`;
  const headers = { apikey: ANON, Authorization: `Bearer ${ANON}` };
  for (const sel of ['id,name,city,venue,artists,date,image,created_at,updated_at', 'id,name,city,venue,artists,date,image,created_at']) {
    try {
      const r = await fetch(`${base}&select=${sel}`, { headers });
      if (!r.ok) continue; // p.sh. kolona updated_at ende s'ekziston
      const data = await r.json();
      if (Array.isArray(data)) return data;
    } catch {
      /* provo pa updated_at */
    }
  }
  return null;
}

const day = (s) => (s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString().slice(0, 10) : undefined);
const maxDay = (arr) => arr.filter(Boolean).sort().at(-1);

export default async function handler(req, res) {
  const today = new Date(Date.now() + 3600_000).toISOString().slice(0, 10); // ora e Shqipërisë
  // Lokalet dhe artistët: evente nga 120 ditët e fundit (faqja e tyre tregon edhe të kaluarat).
  const since = new Date(Date.now() - 120 * 86400_000).toISOString().slice(0, 10);
  const since60 = new Date(Date.now() - 60 * 86400_000).toISOString().slice(0, 10);
  const loaded = await loadEvents(since);
  const events = loaded || [];
  const mod = (e) => day(e.updated_at) || day(e.created_at);

  const urls = [];
  const seen = new Set();
  const add = (path, lastmod, image) => {
    const loc = `${SITE_URL}${path}`;
    if (seen.has(loc)) return;
    seen.add(loc);
    urls.push({ loc, lastmod, image });
  };

  const upcoming = events.filter((e) => e.date >= today);
  const all = maxDay(upcoming.map(mod));
  add('/', all);
  add('/en', all);
  // Qytetet: vetëm ato me evente të ardhshme ose në 60 ditët e fundit (të tjerat janë noindex).
  const activeCities = loaded ? CITIES.filter((c) => events.some((e) => e.city === c && e.date >= since60)) : CITIES;
  for (const c of activeCities) {
    const lm = maxDay(events.filter((e) => e.city === c).map(mod));
    add(`/${citySlug(c)}`, lm);
    add(`/en/${citySlug(c)}`, lm);
  }
  for (const e of upcoming) add(eventPath(e), mod(e), /^https:\/\//.test(e.image || '') ? { loc: e.image, title: e.name } : undefined);
  // Versioni anglisht i eventeve (për turistët që kërkojnë në anglisht).
  for (const e of upcoming) add(`/en${eventPath(e)}`, mod(e));

  const byVenue = new Map();
  for (const e of events) {
    const v = venueSlug(e.venue);
    if (v) byVenue.set(v, [...(byVenue.get(v) || []), e]);
  }
  for (const [v, list] of byVenue) add(`/lokali/${v}`, maxDay(list.map(mod)));

  // Artisti: i njëjti rregull si te faqja (s'ka noindex): kryesori i një eventi ose ≥ 2 evente.
  const byArtist = new Map();
  const head = new Set();
  for (const e of events) {
    const list = splitArtists(e.artists).map(artistSlug).filter((x) => x.length > 2);
    if (list[0]) head.add(list[0]);
    for (const a of new Set(list)) byArtist.set(a, [...(byArtist.get(a) || []), e]);
  }
  for (const [a, list] of byArtist) if (list.length >= 2 || head.has(a)) add(`/artist/${a}`, maxDay(list.map(mod)));

  // Faqja e natës së Vitit të Ri: vetëm deri në mëngjesin e 1 janarit.
  if (today <= '2027-01-01') add('/31-dhjetor', maxDay(events.filter((e) => e.date === '2026-12-31').map(mod)));
  for (const p of STATIC) add(p);

  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
    urls
      .map(
        (u) =>
          `  <url><loc>${xmlEsc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}` +
          (u.image ? `<image:image><image:loc>${xmlEsc(u.image.loc)}</image:loc></image:image>` : '') +
          '</url>'
      )
      .join('\n') +
    '\n</urlset>\n';

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.status(200).send(body);
}

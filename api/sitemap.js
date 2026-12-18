// ============ /sitemap.xml (rewritten here by vercel.json) ============
// Lists every page Google should know about: home, the city pages, every
// upcoming approved event, every venue page and every artist page.
// Rebuilt at most once an hour (CDN cache), so new events get found quickly.
import { restBase } from './_lib/security.js';
import { CITIES, SITE_URL as DEFAULT_SITE_URL, citySlug } from '../shared/constants.js';

const SITE_URL = (process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
import { splitArtists } from '../shared/concierge-text.js';

const ANON = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_KEY || 'sb_publishable_JhQVaiJFTKfWGUdVd_u7rw_Q91S5QcO';

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export default async function handler(req, res) {
  const today = new Date().toISOString().slice(0, 10);
  // Lokalet dhe artistët mbeten në sitemap edhe 120 ditë pas eventit të fundit
  // (faqja e tyre tregon edhe eventet e kaluara), që të mos humbasin pozicionin në Google.
  const since = new Date(Date.now() - 120 * 86400_000).toISOString().slice(0, 10);
  let events = [];
  try {
    const r = await fetch(
      `${restBase()}/events?select=id,venue,artists,date,created_at&status=eq.approved&date=gte.${since}&order=date.asc&limit=5000`,
      { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } }
    );
    const data = await r.json();
    if (Array.isArray(data)) events = data;
  } catch {
    /* still return the static part */
  }

  const urls = [
    { loc: `${SITE_URL}/`, changefreq: 'hourly', priority: '1.0' },
    ...CITIES.map((c) => ({ loc: `${SITE_URL}/${citySlug(c)}`, changefreq: 'hourly', priority: '0.9' })),
    { loc: `${SITE_URL}/en`, changefreq: 'hourly', priority: '0.9' },
    ...CITIES.map((c) => ({ loc: `${SITE_URL}/en/${citySlug(c)}`, changefreq: 'hourly', priority: '0.8' })),
    ...events.filter((e) => e.date >= today).map((e) => ({
      loc: `${SITE_URL}/?event=${encodeURIComponent(e.id)}`,
      lastmod: (e.created_at || '').slice(0, 10) || undefined,
      changefreq: 'daily',
      priority: '0.8',
    })),
  ];
  const venues = new Set(events.map((e) => e.venue).filter(Boolean));
  for (const v of venues) urls.push({ loc: `${SITE_URL}/lokali/${encodeURIComponent(v)}`, changefreq: 'daily', priority: '0.7' });
  const artists = new Set(events.flatMap((e) => splitArtists(e.artists)));
  for (const a of artists) urls.push({ loc: `${SITE_URL}/artist/${encodeURIComponent(a)}`, changefreq: 'daily', priority: '0.7' });
  for (const c of ['tirana', 'saranda', 'ksamil'])
    for (const g of ['guide', 'guida']) urls.push({ loc: `${SITE_URL}/${g}/${c}.html`, changefreq: 'monthly', priority: '0.6' });
  urls.push({ loc: `${SITE_URL}/privacy.html`, changefreq: 'yearly', priority: '0.2' });

  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls
      .map(
        (u) =>
          `  <url><loc>${xmlEsc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
      )
      .join('\n') +
    '\n</urlset>\n';

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.status(200).send(body);
}

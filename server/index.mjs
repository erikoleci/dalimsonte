// Serveri për hostim në VPS (në vend të Vercel + Supabase).
// - shërben faqen e ndërtuar (dist/) me të njëjtat rregulla si vercel.json
// - ekzekuton /api/*.js me të njëjtën formë (req, res) si Vercel
// - /rest/v1/*  → PostgREST i brendshëm (vetëm lexim për publikun)
// - /storage/v1/object/... → fotot e eventeve në disk
// Nuk përdoret në Vercel: atje këto i bën vetë platforma.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rateLimit, getClientIp, requireAdmin, hasImportToken } from '../api/_lib/security.js';
import crypto from 'node:crypto';
import { eventSchema, performerType } from '../shared/event-schema.js';
import { splitArtists } from '../shared/concierge-text.js';
import { eventPath, eventKeyFromSlug, venueSlug, artistSlug } from '../shared/slug.js';
import { initStats, recordHit, statsSummary } from './stats.mjs';
import { CITY_BY_SLUG, SITE_URL as DEFAULT_SITE } from '../shared/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const API_DIR = path.join(ROOT, 'api');
const UPLOADS = process.env.UPLOAD_DIR || path.join(ROOT, 'data', 'uploads');
const REST_URL = (process.env.REST_URL || 'http://rest:3000').replace(/\/+$/, '');
const PORT = Number(process.env.PORT || 3000);
const BUCKET = 'event-images';
const MAX_UPLOAD = 5 * 1024 * 1024; // si në Supabase: 5 MB
const IMG_TYPES = { 'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/webp': ['webp'] };
const NAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;
const CITY_RE = /^\/(tirane|durres|vlore|sarande|ksamil|dhermi|himare|shkoder|korce|elbasan|fier|berat|pogradec|shengjin)\/?$/;
const SPA_RE = /^\/(te-ruajturat|publiko|admin|lokali\/[^/]+|artist\/[^/]+|bashke\/[^/]+)\/?$/;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), payment=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self'; connect-src 'self'; frame-src https://challenges.cloudflare.com https://maps.google.com https://www.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml', '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.webmanifest': 'application/manifest+json',
};

// --- Vercel-style helpers on the response object ---
function enhance(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); return res; };
  res.send = (b) => {
    if (b !== null && typeof b === 'object' && !Buffer.isBuffer(b)) return res.json(b);
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(b); return res;
  };
  return res;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooBig = () => Object.assign(new Error('too big'), { code: 413 });
    if (Number(req.headers['content-length'] || 0) > limit) { req.resume(); return reject(tooBig()); }
    const chunks = []; let size = 0; let over = false;
    req.on('data', (c) => { size += c.length; if (size > limit) over = true; else chunks.push(c); });
    req.on('end', () => (over ? reject(tooBig()) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

const handlers = new Map();
async function loadHandler(name) {
  if (!handlers.has(name)) {
    const file = path.join(API_DIR, `${name}.js`);
    handlers.set(name, fs.existsSync(file) ? (await import(pathToFileURL(file).href)).default : null);
  }
  return handlers.get(name);
}

async function runApi(name, req, res, url, extraQuery = {}) {
  const handler = await loadHandler(name);
  if (!handler) return res.status(404).json({ error: 'Not found' });
  req.query = { ...Object.fromEntries(url.searchParams), ...extraQuery };
  if (!['GET', 'HEAD'].includes(req.method)) {
    let raw;
    try { raw = await readBody(req, 1024 * 1024); } catch { res.setHeader('Connection', 'close'); return res.status(413).json({ error: 'Kërkesë shumë e madhe' }); }
    const type = String(req.headers['content-type'] || '');
    if (type.includes('application/json')) {
      try { req.body = raw.length ? JSON.parse(raw.toString('utf8')) : {}; } catch { return res.status(400).json({ error: 'JSON i pavlefshëm' }); }
    } else req.body = raw.toString('utf8');
  }
  res.setHeader('Cache-Control', 'no-store');
  await handler(req, res);
}

// Publiku lexon vetëm nga PostgREST (anon sheh vetëm eventet e aprovuara).
async function proxyRest(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
  const target = `${REST_URL}${url.pathname.replace(/^\/rest\/v1/, '')}${url.search}`;
  const headers = { Accept: req.headers.accept || 'application/json' };
  if (req.headers.prefer) headers.Prefer = String(req.headers.prefer);
  const r = await fetch(target, { method: req.method, headers });
  res.statusCode = r.status;
  for (const h of ['content-type', 'content-range']) if (r.headers.get(h)) res.setHeader(h, r.headers.get(h));
  res.setHeader('Cache-Control', 'no-store');
  res.end(Buffer.from(await r.arrayBuffer()));
}

async function uploadImage(req, res, name) {
  if (!NAME_RE.test(name)) return res.status(400).json({ error: 'Emër i pavlefshëm' });
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const ext = name.split('.').pop();
  if (!IMG_TYPES[type] || !IMG_TYPES[type].includes(ext)) return res.status(415).json({ error: 'Lejohen vetëm foto JPG, PNG, WEBP' });
  const { allowed } = await rateLimit(`upload:${getClientIp(req)}`, { windowMs: 10 * 60 * 1000, max: 300 });
  if (!allowed) return res.status(429).json({ error: 'Shumë ngarkime. Provo pas pak.' });
  let buf;
  try { buf = await readBody(req, MAX_UPLOAD); } catch (e) { res.setHeader('Connection', 'close'); return res.status(e.code === 413 ? 413 : 400).json({ error: 'Foto shumë e madhe (max 5 MB)' }); }
  if (!buf.length) return res.status(400).json({ error: 'Foto bosh' });
  await fsp.mkdir(path.join(UPLOADS, BUCKET), { recursive: true });
  try {
    await fsp.writeFile(path.join(UPLOADS, BUCKET, name), buf, { flag: 'wx' }); // asnjëherë mbishkrim
  } catch (e) {
    if (e.code === 'EEXIST') return res.status(409).json({ error: 'Ekziston' });
    throw e;
  }
  res.status(200).json({ Key: `${BUCKET}/${name}` });
}

// Importi i posterave nga Instagram (vetëm me token-in e importit të pronarit): serveri e shkarkon
// foton nga CDN-ja e Instagram/Facebook dhe e ruan te fotot e eventeve. Asnjë host tjetër s'lejohet.
const IMPORT_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;
async function importImage(req, res) {
  if (!(await hasImportToken(req).catch(() => false))) return res.status(401).json({ error: 'Pa autorizim' });
  let body = {};
  try { body = JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}'); } catch { return res.status(400).json({ error: 'JSON i pavlefshëm' }); }
  let u;
  try { u = new URL(String(body.url || '')); } catch { return res.status(400).json({ error: 'URL e pavlefshme' }); }
  if (u.protocol !== 'https:' || !IMPORT_HOSTS.test(u.hostname)) return res.status(400).json({ error: 'Host i palejuar' });
  const r = await fetch(u, { redirect: 'error' }).catch(() => null);
  if (!r || !r.ok) return res.status(502).json({ error: 'Shkarkimi dështoi' });
  const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!IMG_TYPES[type]) return res.status(415).json({ error: 'Jo foto' });
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > MAX_UPLOAD) return res.status(413).json({ error: 'Madhësi e pavlefshme' });
  const name = `${crypto.randomUUID()}.${IMG_TYPES[type][0]}`;
  await fsp.mkdir(path.join(UPLOADS, BUCKET), { recursive: true });
  await fsp.writeFile(path.join(UPLOADS, BUCKET, name), buf, { flag: 'wx' });
  res.status(200).json({ url: `${SITE}/storage/v1/object/public/${BUCKET}/${name}` });
}

async function serveFile(res, file, cache) {
  const st = await fsp.stat(file).catch(() => null);
  if (!st || !st.isFile()) return false;
  res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  res.setHeader('Content-Length', st.size);
  res.setHeader('Cache-Control', cache);
  fs.createReadStream(file).pipe(res);
  return true;
}


// SEO: titulli, përshkrimi dhe canonical i saktë që në HTML (para JavaScript-it),
// që Google të mos i shohë faqet e qyteteve/lokaleve si kopje të faqes kryesore.
const SITE = (process.env.SITE_URL || DEFAULT_SITE).replace(/\/+$/, '');
let INDEX_HTML = null;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const BLOCK_STYLE = 'max-width:860px;margin:0 auto;padding:96px 20px;color:#ddd;font-family:system-ui,sans-serif';
const QUIZ_BLOCK = `<main style="${BLOCK_STYLE}"><h1>Çfarë tipi nate je? Kuizi i natës</h1>
<p>5 pyetje të shpejta për mënyrën si del natën. Në fund merr tipin tënd dhe eventet e sotme në Shqipëri që të përshtaten.</p>
<h2>6 tipat e natës</h2><ul>
<li><strong>Techno i Bllokut</strong>: bass, drita dhe DJ deri në mëngjes. <a href="/tirane">Evente techno në Tiranë</a></li>
<li><strong>Mbreti i Tavolinës VIP</strong>: tavolina, këngëtar live dhe muzikë shqip.</li>
<li><strong>Shpirt Live</strong>: koncerte dhe grupe live.</li>
<li><strong>Hip Hop-ist i Natës</strong>: rap, R&amp;B dhe afterparty.</li>
<li><strong>Elegant i Lounge-it</strong>: koktej, muzikë e butë, biseda.</li>
<li><strong>Zjarri Latino</strong>: reggaeton, salsa dhe pistë kërcimi.</li></ul>
<p><a href="/">Eventet sonte</a> · <a href="/wrapped">Wrapped 2026</a></p></main>`;
const WRAPPED_BLOCK = `<main style="${BLOCK_STYLE}"><h1>Wrapped 2026: viti yt i natës</h1>
<p>Sa net dole në 2026, cili ishte lokali yt #1 dhe artisti yt i vitit. Krijo kartën tënde dhe ndaje në story.</p>
<p><a href="/kuiz">Kuizi: çfarë tipi nate je?</a> · <a href="/">Eventet sonte</a></p></main>`;

function metaFor(pathname) {
  const clean = pathname.replace(/\/+$/, '') || '/';
  let m;
  // Anglisht për turistët: /en dhe /en/<qytet>, të lidhura me versionin shqip (hreflang).
  if (clean === '/en') {
    return { path: '/en', alt: '', lang: 'en', events: {}, title: `What's on in Albania tonight & this week (${monthYearEn()}): nightlife, parties, concerts`,
      description: 'Just landed in Albania? See tonight’s parties, live concerts, clubs and beach events in Tirana, Durrës, Vlorë, Sarandë, Ksamil and more — updated daily by the venues. Reserve with one WhatsApp message.' };
  }
  if (clean.startsWith('/en/') && (m = CITY_RE.exec(clean.slice(3)))) {
    const city = CITY_BY_SLUG[m[1]] || m[1];
    return { path: `/en/${m[1]}`, alt: `/${m[1]}`, lang: 'en', events: { city }, title: `${cityEn(city)} nightlife tonight & this week (${monthYearEn()}): clubs, parties, live music`,
      description: `Things to do at night in ${cityEn(city)}, Albania: tonight’s parties, concerts, DJs and bars, posted daily by the venues themselves. Dates, times, prices and WhatsApp reservations in English.` };
  }
  if ((m = /^(\/en)?\/event\/([^/]+)$/.exec(clean))) {
    return { eventSlug: m[2], lang: m[1] ? 'en' : 'sq' };
  }
  if (clean === '/31-dhjetor') {
    return { path: clean, nye: true, title: 'Ku dalim 31 dhjetor 2026? Të gjitha festat e Vitit të Ri në Shqipëri | Ku Dalim Sonte?',
      description: 'Të gjitha festat e natës së Vitit të Ri në Tiranë, Durrës, Vlorë, Korçë, Shkodër e më shumë: artistët, ora, çmimi dhe rezervimi në WhatsApp.' };
  }
  if (clean === '/kuiz') {
    return { path: clean, block: QUIZ_BLOCK, title: 'Çfarë tipi nate je? Kuizi i natës | Ku Dalim Sonte?',
      description: '5 pyetje dhe mëson çfarë tipi nate je: Techno i Bllokut, Mbreti i Tavolinës VIP, Shpirt Live… pastaj eventet e sotme që të përshtaten.' };
  }
  if (clean === '/wrapped') {
    return { path: clean, block: WRAPPED_BLOCK, title: 'Wrapped 2026: viti yt i natës | Ku Dalim Sonte?',
      description: 'Sa net dole në 2026, lokali yt #1 dhe artisti yt i vitit. Krijo kartën tënde Wrapped dhe ndaje në story.' };
  }
  if (clean === '/publiko') {
    return { path: clean, title: 'Publiko eventin falas — Ku Dalim Sonte?',
      description: 'Ke lokal? Publiko festën, koncertin ose eventin falas dhe merr rezervime në WhatsApp.' };
  }
  if (clean === '/') return { path: '/', alt: '', events: {} };
  if ((m = CITY_RE.exec(pathname))) {
    const city = CITY_BY_SLUG[m[1]] || m[1];
    return { path: `/${m[1]}`, alt: `/${m[1]}`, events: { city }, title: `Evente sonte në ${city} — Ku Dalim Sonte?`,
      description: `Ku të dalësh sonte në ${city}: festa, koncerte, DJ dhe evente nga lokalet. Rezervo me një mesazh në WhatsApp.` };
  }
  if ((m = /^\/(lokali|artist)\/([^/]+)$/.exec(clean))) {
    let name; try { name = decodeURIComponent(m[2]); } catch { return null; }
    if (!name || name.length > 80) return null;
    return m[1] === 'lokali'
      ? { path: clean, entity: { kind: 'lokali', name }, title: `${name} — evente | Ku Dalim Sonte?`, description: `Eventet e ardhshme te ${name}: data, ora, çmimi dhe rezervim në WhatsApp.` }
      : { path: clean, entity: { kind: 'artist', name }, title: `${name} — koncerte dhe evente | Ku Dalim Sonte?`, description: `Ku këndon ${name}: datat, lokalet dhe rezervimi për koncertet e ardhshme në Shqipëri.` };
  }
  if (/^\/(te-ruajturat|admin|bashke\/)/.test(clean)) return { path: clean, noindex: true };
  return null;
}

// Lista e eventeve të ardhshme direkt në HTML (para JavaScript-it), që Google
// t'i lexojë menjëherë. React e zëvendëson këtë përmbajtje kur ngarkohet faqja.
const SSR_CACHE = new Map();
async function upcomingEvents(city) {
  const key = city || '*';
  const hit = SSR_CACHE.get(key);
  if (hit && Date.now() - hit.t < 60_000) return hit.rows;
  const today = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const q = `select=id,name,venue,city,date,time,artists,image,description,address,price,lat,lng,created_at&date=gte.${today}&order=date.asc,time.asc&limit=60` + (city ? `&city=eq.${encodeURIComponent(city)}` : '');
  let rows = [];
  try {
    const r = await fetch(`${REST_URL}/events?${q}`, { headers: { Accept: 'application/json' } });
    if (r.ok) rows = await r.json();
  } catch {}
  SSR_CACHE.set(key, { t: Date.now(), rows });
  return rows;
}
const venueLink = (v) => (v ? `<a href="/lokali/${venueSlug(v)}">${esc(v)}</a>` : '');
const artistLinks = (a) => {
  const list = splitArtists(a);
  return list.length ? list.map((x) => `<a href="/artist/${artistSlug(x)}">${esc(x)}</a>`).join(', ') : esc(a || '');
};
const MONTHS = ['jan', 'shk', 'mar', 'pri', 'maj', 'qer', 'kor', 'gus', 'sht', 'tet', 'nën', 'dhj'];
const EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Qytetet me evente të ardhshme ose në 60 ditët e fundit (për lidhjet e brendshme).
async function activeCityList() {
  const rows = await allEvents();
  return Object.entries(CITY_BY_SLUG).filter(([, c]) => rows.some((e) => e.city === c && daysAgo(e.date) <= 60));
}
function ssrBlock(rows, city, lang = 'sq', cities = []) {
  const en = lang === 'en';
  const where = en ? ` in ${city || 'Albania'}` : city ? ` në ${city}` : ' në Shqipëri';
  const items = rows.map((e) => {
    const [y, mo, d] = String(e.date).split('-');
    const when = `${Number(d)} ${(en ? EN : MONTHS)[Number(mo) - 1] || ''}${e.time ? ' · ' + String(e.time).slice(0, 5) : ''}`;
    return `<li><a href="${eventPath(e)}">${esc(e.name)}</a> — ${venueLink(e.venue)}, ${esc(e.city)} · ${esc(when)}${e.artists ? ' · ' + artistLinks(e.artists) : ''}</li>`;
  }).join('');
  return `<main style="max-width:860px;margin:0 auto;padding:96px 20px;color:#ddd;font-family:system-ui,sans-serif">
<h1>${en ? 'Things to do tonight' : 'Ku Dalim Sonte? — Evente sonte'}${esc(where)}</h1>
<p>${en ? 'Parties, concerts and DJ events posted by venues. Reserve with one WhatsApp message.' : 'Festa, koncerte, DJ dhe evente të publikuara nga lokalet. Rezervo me një mesazh në WhatsApp.'}</p>
${items ? `<h2>${en ? 'Upcoming events' : 'Eventet e ardhshme'}${esc(where)}</h2><ul>${items}</ul>` : `<p>${en ? 'No events published yet' : "Ende s'ka evente të publikuara"}${esc(where)}.</p>`}
<p><a href="/publiko">${en ? 'Own a venue? Post your event for free' : 'Ke lokal? Publiko eventin falas'}</a> · <a href="${en ? '/' : '/en'}">${en ? 'Shqip' : 'English'}</a></p>
${cities.length ? `<h2>${en ? 'Events by city' : 'Evente sipas qytetit'}</h2><p>${cities.map(([slug, c]) => `<a href="${en ? '/en' : ''}/${slug}">${esc(en ? `Events in ${c}` : `Evente në ${c}`)}</a>`).join(' · ')}</p>` : ''}
${en ? '' : '<p><a href="/kuiz">Kuizi: çfarë tipi nate je?</a></p>'}
${en ? '<p><a href="/guide/tirana.html">Tirana nightlife guide</a> · <a href="/guide/saranda.html">Saranda guide</a> · <a href="/guide/ksamil.html">Ksamil guide</a></p>' : ''}
</main>`;
}
function eventsJsonLd(rows) {
  if (!rows.length) return '';
  const list = {
    '@context': 'https://schema.org', '@type': 'ItemList',
    // Faqet-listë japin vetëm URL-të; të dhënat e plota Event janë te faqja e secilit event (pa dublikime).
    itemListElement: rows.slice(0, 30).map((e, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}${eventPath(e)}`, name: e.name })),
  };
  return `<script type="application/ld+json">${JSON.stringify(list).replace(/</g, '\\u003c')}</script>`;
}

// Një event i vetëm. PostgREST anon kthen vetëm eventet e aprovuara.
async function oneEvent(id) {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id || '')) return null;
  try {
    const r = await fetch(`${REST_URL}/events?select=*&id=eq.${id}&limit=1`, { headers: { Accept: 'application/json' } });
    return r.ok ? (await r.json())[0] || null : null;
  } catch {
    return null;
  }
}
// /event/<…>-a50e68a1 → eventi me UUID që nis me a50e68a1
async function eventByKey(key) {
  if (!/^[0-9a-f]{8}$/.test(key || '')) return null;
  try {
    const r = await fetch(`${REST_URL}/events?select=*&id=gte.${key}-0000-0000-0000-000000000000&id=lte.${key}-ffff-ffff-ffff-ffffffffffff&limit=2`, { headers: { Accept: 'application/json' } });
    const rows = r.ok ? await r.json() : [];
    return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  } catch {
    return null;
  }
}
const todayYMD = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
const MONTHS_EN_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Emrat që përdorin turistët në Google ("Tirana nightlife", "Saranda").
const CITY_EN = { 'Tiranë': 'Tirana', 'Durrës': 'Durres', 'Vlorë': 'Vlora', 'Sarandë': 'Saranda', 'Korçë': 'Korca', 'Shkodër': 'Shkoder', 'Himarë': 'Himara', 'Dhërmi': 'Dhermi', 'Shëngjin': 'Shengjin', 'Berat': 'Berat', 'Elbasan': 'Elbasan', 'Fier': 'Fier', 'Ksamil': 'Ksamil', 'Pogradec': 'Pogradec' };
const cityEn = (c) => CITY_EN[c] || c;
function monthYearEn() {
  const d = new Date(Date.now() + 3600_000);
  return `${MONTHS_EN_LONG[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`;
}
function dateEn(ymd) {
  const [y, mo, d] = String(ymd).split('-').map(Number);
  const wd = WEEKDAYS_EN[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${wd} ${d} ${MONTHS_EN_LONG[mo - 1] || ''} ${y}`;
}
// Çmimet i përkthejmë vetëm kur janë të qarta (falas / shifër); pjesën tjetër e lëmë jashtë.
function priceEn(p) {
  if (!p) return '';
  if (/falas|free/i.test(p)) return 'Free entry';
  return /\d/.test(p) ? String(p).replace(/lek[ëe]?/gi, 'ALL').replace(/\bL\b/g, 'ALL').replace(/hyrja/i, 'Entry').replace(/bileta/i, 'Tickets').replace(/\/person/i, '/person') : '';
}
const MONTHS_LONG = ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor'];
const daysAgo = (ymd) => Math.floor((Date.parse(todayYMD()) - Date.parse(ymd)) / 86400_000);
// Faqja e eventit: canonical /event/<slug>, titull me qytet e datë, foto e posterit për ndarjet.
function eventMeta(e, en = false) {
  if (en) return eventMetaEn(e);
  const [y, mo, d] = String(e.date).split('-');
  const dateTxt = `${Number(d)} ${MONTHS_LONG[Number(mo) - 1] || ''} ${y}`;
  const when = [dateTxt, e.time && String(e.time).slice(0, 5), e.price].filter(Boolean).join(' · ');
  const venuePart = e.name.toLowerCase().includes(String(e.venue || '').toLowerCase()) ? e.city : `${e.venue}, ${e.city}`;
  const past = e.date < todayYMD();
  const desc = String(e.description || '').replace(/\s+/g, ' ').trim();
  return {
    path: eventPath(e),
    alt: eventPath(e),
    title: `${e.name} – ${venuePart} · ${dateTxt} | Ku Dalim Sonte?`,
    description: `${past ? 'Ka përfunduar · ' : ''}${e.venue}, ${e.city} · ${when}.${desc ? ' ' + desc.slice(0, 120) : ''}${past ? "" : " Rezervo në WhatsApp."}`.slice(0, 300),
    image: (/^https:\/\//.test(e.image || '') && e.image) || (e.gallery_urls || []).find((u) => /^https:\/\//.test(u)) || '',
    noindex: past && daysAgo(e.date) > 60,
    event: e,
  };
}
function eventMetaEn(e) {
  const past = e.date < todayYMD();
  const when = dateEn(e.date);
  const time = e.time ? String(e.time).slice(0, 5) : '';
  const venuePart = e.name.toLowerCase().includes(String(e.venue || '').toLowerCase()) ? e.city : `${e.venue}, ${e.city}`;
  const pe = priceEn(e.price);
  const lineup = e.artists ? ` Line-up: ${splitArtists(e.artists).join(', ')}.` : '';
  return {
    path: `/en${eventPath(e)}`,
    alt: eventPath(e),
    lang: 'en',
    title: `${e.name} – ${venuePart.replace(e.city, cityEn(e.city))}, Albania · ${when} | Ku Dalim Sonte?`,
    description: `${past ? 'This event has ended · ' : ''}${e.venue}, ${cityEn(e.city)}, Albania · ${when}${time ? ' at ' + time : ''}${pe ? ' · ' + pe : ''}.${lineup}${past ? '' : ' See the poster, map and reserve with one WhatsApp message.'}`.slice(0, 300),
    image: (/^https:\/\//.test(e.image || '') && e.image) || (e.gallery_urls || []).find((u) => /^https:\/\//.test(u)) || '',
    noindex: past && daysAgo(e.date) > 60,
    event: e,
  };
}
function breadcrumbLd(items) {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${url}` })),
  };
}
function citySlugOf(city) {
  return Object.entries(CITY_BY_SLUG).find(([, c]) => c === city)?.[0] || '';
}
function eventBlock(e, related, en = false) {
  if (en) return eventBlockEn(e, related);
  const [y, mo, d] = String(e.date).split('-');
  const when = [`${Number(d)} ${MONTHS_LONG[Number(mo) - 1] || ''} ${y}`, e.time && String(e.time).slice(0, 5)].filter(Boolean).join(' · ');
  const line = (t) => (t ? `<p>${esc(t)}</p>` : '');
  const past = e.date < todayYMD();
  const cs = citySlugOf(e.city);
  const rel = related.length
    ? `<h2>${past ? 'Eventet e ardhshme' : 'Evente të tjera'}${e.city ? ' në ' + esc(e.city) : ''}</h2><ul>${related.map((r) => `<li><a href="${eventPath(r)}">${esc(r.name)}</a> — ${venueLink(r.venue)} · ${esc(fmtWhen(r))}</li>`).join('')}</ul>`
    : '';
  return `<main style="max-width:860px;margin:0 auto;padding:96px 20px;color:#ddd;font-family:system-ui,sans-serif">
<nav><a href="/">Ku Dalim Sonte?</a>${cs ? ` › <a href="/${cs}">${esc(e.city)}</a>` : ''}${e.venue ? ` › ${venueLink(e.venue)}` : ''}</nav>
${past ? '<p><strong>Ky event ka përfunduar.</strong></p>' : ''}
<h1>${esc(e.name)}</h1>
<p>${venueLink(e.venue)}, ${esc(e.city)} · ${esc(when)}</p>${e.address ? line('Adresa: ' + e.address) : ''}${e.artists ? `<p>${artistLinks(e.artists)}</p>` : ''}${line(e.price)}${line(e.description)}
${rel}
<p>${cs ? `<a href="/${cs}">Evente sonte në ${esc(e.city)}</a> · ` : ''}<a href="/">Të gjitha eventet</a></p>
</main>`;
}

function eventBlockEn(e, related) {
  const past = e.date < todayYMD();
  const cs = citySlugOf(e.city);
  const when = [dateEn(e.date), e.time && String(e.time).slice(0, 5)].filter(Boolean).join(' · ');
  const pe = priceEn(e.price);
  const rel = related.length
    ? `<h2>${past ? 'Upcoming events' : 'More events'}${e.city ? ' in ' + esc(e.city) : ''}</h2><ul>${related.map((r) => `<li><a href="/en${eventPath(r)}">${esc(r.name)}</a> — ${venueLink(r.venue)} · ${esc(dateEn(r.date))}${r.time ? ' · ' + esc(String(r.time).slice(0, 5)) : ''}</li>`).join('')}</ul>`
    : '';
  return `<main style="max-width:860px;margin:0 auto;padding:96px 20px;color:#ddd;font-family:system-ui,sans-serif">
<nav><a href="/en">Ku Dalim Sonte? (EN)</a>${cs ? ` › <a href="/en/${cs}">${esc(e.city)}</a>` : ''}${e.venue ? ` › ${venueLink(e.venue)}` : ''}</nav>
${past ? '<p><strong>This event has ended.</strong></p>' : ''}
<h1>${esc(e.name)}</h1>
<p>${venueLink(e.venue)}, ${esc(e.city)}, Albania · ${esc(when)}</p>${e.address ? `<p>Address: ${esc(e.address)}</p>` : ''}${e.artists ? `<p>Line-up: ${artistLinks(e.artists)}</p>` : ''}${pe ? `<p>${esc(pe)}</p>` : ''}
<p>Reserve a table or ask the venue with one WhatsApp message from this page. <a href="${eventPath(e)}">Shqip</a></p>
${rel}
<p>${cs ? `<a href="/en/${cs}">${esc(e.city)} nightlife tonight</a> · ` : ''}<a href="/en">All events in Albania</a> · <a href="/guide/tirana.html">Tirana nightlife guide</a></p>
</main>`;
}
// Faqet e lokaleve dhe artistëve: eventet e vërteta (të ardhshme + të kaluara) direkt në HTML,
// që Google t'i lexojë pa JavaScript. Njerëzit i kërkojnë kryesisht me emrin e lokalit/artistit.
let ALL_CACHE = { t: 0, rows: [] };
async function allEvents() {
  if (Date.now() - ALL_CACHE.t < 120_000) return ALL_CACHE.rows;
  const sel = 'select=id,name,venue,city,date,time,artists,image,gallery_urls,description,address,price,lat,lng,phone,instagram,created_at';
  let rows = [];
  try {
    const r = await fetch(`${REST_URL}/events?${sel}&order=date.desc&limit=5000`, { headers: { Accept: 'application/json' } });
    if (r.ok) rows = await r.json();
  } catch {}
  if (!Array.isArray(rows)) rows = [];
  ALL_CACHE = { t: Date.now(), rows };
  return rows;
}
async function entityEvents(kind, slug) {
  const rows = await allEvents();
  return kind === 'lokali'
    ? rows.filter((e) => venueSlug(e.venue) === slug)
    : rows.filter((e) => splitArtists(e.artists).some((a) => artistSlug(a) === slug));
}
// Artisti merr faqe të indeksueshme vetëm kur është kryesori i një eventi ose ka ≥ 2 evente
// (DJ-të rezidentë dhe emrat e cunguar nuk krijojnë faqe të holla).
function artistQualifies(slug, rows) {
  return rows.length >= 2 || rows.some((e) => artistSlug(splitArtists(e.artists)[0] || '') === slug);
}
const mostCommon = (arr) => {
  const c = new Map();
  for (const x of arr) if (x) c.set(x, (c.get(x) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
};
function fmtWhen(e, withYear = false) {
  const [y, mo, d] = String(e.date).split('-');
  return `${Number(d)} ${MONTHS[Number(mo) - 1] || ''}${withYear ? ' ' + y : ''}${e.time ? ' · ' + String(e.time).slice(0, 5) : ''}`;
}
function entityMeta(kind, name, rows) {
  const today = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const upcoming = rows.filter((e) => e.date >= today).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  const past = rows.filter((e) => e.date < today).slice(0, 15);
  const isVenue = kind === 'lokali';
  const display = isVenue ? mostCommon(rows.map((e) => e.venue)) || name
    : mostCommon(rows.flatMap((e) => splitArtists(e.artists)).filter((a) => artistSlug(a) === name)) || name;
  const city = mostCommon(rows.map((e) => e.city));
  const year = today.slice(0, 4);
  const next = upcoming[0];
  const pick = (f) => rows.find((e) => e[f])?.[f] || '';
  const address = isVenue ? pick('address') : '';
  const phone = isVenue ? pick('phone') : '';
  const insta = isVenue ? String(pick('instagram')).replace(/^@/, '') : '';
  const cityTxt = city && !display.toLowerCase().includes(city.toLowerCase()) ? ' ' + city : '';
  const n = upcoming.length;
  const shortWhen = (e) => fmtWhen(e).replace(/ · .*/, '');
  // Titujt ndjekin atë që kërkojnë njerëzit ("colony club", "xhensila myrtezaj"): emri + çfarë ka radhës.
  const title = isVenue
    ? (n
      ? `${display}${cityTxt}: ${n === 1 ? 'eventi i radhës ' + shortWhen(next) : n + ' evente të ardhshme'} · program & rezervime`
      : `${display}${cityTxt} — programi i eventeve ${year}, çmime & rezervime`)
    : (next
      ? `${display} — koncerti i radhës: ${shortWhen(next)}, ${next.venue}${next.city && !String(next.venue).includes(next.city) ? ' ' + next.city : ''}`
      : `${display} — koncerte ${year}, data & ku këndon`);
  const nextTxt = next ? `${next.name}, ${fmtWhen(next)}${isVenue ? '' : ' te ' + next.venue + ', ' + next.city}` : '';
  const priceTxt = next?.price && /\d|falas/i.test(next.price) ? ` Çmimi: ${next.price}.` : '';
  const description = isVenue
    ? (next ? `${n > 1 ? n + ' evente te ' + display + '. I radhës' : 'Eventi i radhës te ' + display}: ${nextTxt}.${priceTxt} ` : `Të gjitha eventet te ${display}${city ? ' në ' + city : ''}. `) + 'Orari, artistët dhe rezervim me një mesazh në WhatsApp.'
    : (next ? `${display} live: ${nextTxt}.${priceTxt} ` : `Koncertet dhe eventet e ${display} në Shqipëri. `) + 'Të gjitha datat, lokalet dhe rezervimi në WhatsApp.';
  const li = (e) => `<li><a href="${eventPath(e)}">${esc(e.name)}</a> — ${isVenue ? esc(fmtWhen(e, true)) + (e.artists ? ' · ' + artistLinks(e.artists) : '') : venueLink(e.venue) + ', ' + esc(e.city) + ' · ' + esc(fmtWhen(e, true))}${e.price ? ' · ' + esc(e.price) : ''}</li>`;
  const info = isVenue
    ? [address && `Adresa: ${esc(address)}${city ? ', ' + esc(city) : ''}`, phone && `Rezervime: <a href="tel:${esc(String(phone).replace(/\s+/g, ''))}">${esc(phone)}</a>`, insta && `Instagram: <a href="https://www.instagram.com/${encodeURIComponent(insta)}/" rel="nofollow">@${esc(insta)}</a>`].filter(Boolean).map((t) => `<p>${t}</p>`).join('')
    : '';
  const others = isVenue
    ? [...new Set(rows.flatMap((e) => splitArtists(e.artists)))].slice(0, 20)
    : [...new Set(rows.map((e) => e.venue).filter(Boolean))].slice(0, 20);
  const citySlugPath = Object.entries(CITY_BY_SLUG).find(([, c]) => c === city)?.[0];
  const block = `<main style="max-width:860px;margin:0 auto;padding:96px 20px;color:#ddd;font-family:system-ui,sans-serif">
<h1>${esc(display)}${isVenue && city ? ' — ' + esc(city) : ''}: ${isVenue ? 'evente dhe program' : 'koncerte dhe evente ' + year}</h1>
<p>${isVenue ? `Të gjitha eventet te ${esc(display)}${city ? ' në ' + esc(city) : ''}: festa, koncerte dhe DJ, me orar, çmim dhe rezervim në WhatsApp.` : `Ku këndon ${esc(display)}: datat e koncerteve, lokalet dhe rezervimi.`}</p>
${info}
<h2>${isVenue ? 'Eventet e ardhshme' : 'Koncertet e ardhshme'}</h2>
${upcoming.length ? `<ul>${upcoming.map(li).join('')}</ul>` : `<p>Për momentin s'ka event të ri të publikuar. Shiko <a href="${citySlugPath ? '/' + citySlugPath : '/'}">eventet e sonte${city ? ' në ' + esc(city) : ''}</a>.</p>`}
${past.length ? `<h2>${isVenue ? 'Eventet e kaluara' : 'Koncertet e kaluara'}</h2><ul>${past.map(li).join('')}</ul>` : ''}
${others.length ? `<h2>${isVenue ? 'Artistë që kanë dalë këtu' : 'Lokalet ku ka kënduar'}</h2><p>${others.map((o) => isVenue ? `<a href="/artist/${artistSlug(o)}">${esc(o)}</a>` : venueLink(o)).join(' · ')}</p>` : ''}
<p>${citySlugPath ? `<a href="/${citySlugPath}">Evente sonte në ${esc(city)}</a> · ` : ''}<a href="/">Të gjitha eventet</a></p>
</main>`;
  return { title, description, block, upcoming };
}

const NOT_FOUND_BLOCK = `<main style="max-width:860px;margin:0 auto;padding:96px 20px;color:#ddd;font-family:system-ui,sans-serif">
<h1>Faqja nuk u gjet</h1><p>Kjo faqe nuk ekziston ose eventi është hequr.</p>
<p><a href="/">Eventet sonte</a> · <a href="/tirane">Tiranë</a> · <a href="/durres">Durrës</a> · <a href="/vlore">Vlorë</a> · <a href="/shkoder">Shkodër</a> · <a href="/sarande">Sarandë</a> · <a href="/publiko">Publiko eventin falas</a></p></main>`;

async function indexHtml() {
  if (INDEX_HTML === null) INDEX_HTML = await fsp.readFile(path.join(DIST, 'index.html'), 'utf8').catch(() => '');
  return INDEX_HTML;
}
async function notFoundPage() {
  const base = await indexHtml();
  if (!base) return { status: 404, html: 'Not found' };
  const h = base.replace(/<title>[^<]*<\/title>/, '<title>Faqja nuk u gjet — Ku Dalim Sonte?</title>')
    .replace(/<link rel="canonical" href="[^"]*"\s*\/?>/, '')
    .replace('</head>', '<meta name="robots" content="noindex" />\n</head>')
    .replace('<div id="root"></div>', () => `<div id="root">${NOT_FOUND_BLOCK}</div>`);
  return { status: 404, html: h };
}
const setTagContent = (h, re, tag) => (re.test(h) ? h.replace(re, () => tag) : h.replace('</head>', () => `${tag}\n</head>`));

// Kthen { status, html } ose { status: 301, location } ose null (s'është faqe e aplikacionit).
async function pageHtml(pathname, eventId) {
  let meta = metaFor(pathname);
  if (!meta) return null;
  // Lidhjet e vjetra /?event=<uuid> → 301 te URL-ja e pastër e eventit.
  if (eventId && meta.events) {
    const e = await oneEvent(eventId);
    if (e) return { status: 301, location: eventPath(e) };
  }
  let related = [];
  if (meta.eventSlug) {
    const e = await eventByKey(eventKeyFromSlug(meta.eventSlug));
    if (!e) return notFoundPage();
    const want = eventPath(e);
    const isEn = meta.lang === 'en';
    if (`/event/${meta.eventSlug}` !== want) return { status: 301, location: (isEn ? '/en' : '') + want };
    meta = eventMeta(e, isEn);
    const up = (await upcomingEvents(e.city)).filter((r) => r.id !== e.id);
    related = [...up.filter((r) => r.venue === e.venue), ...up.filter((r) => r.venue !== e.venue)].slice(0, 6);
  }
  // Lokali/artisti: emrat e vjetër (me hapësira, shkronja të mëdha) → 301 te slug-u.
  if (meta.entity) {
    const isArtist = meta.entity.kind === 'artist';
    // Linket e vjetra me disa artistë bashkë ("Xhoni & Edra" / "xhoni-dhe-edra") → faqja e artistit të parë që ka evente.
    const parts = isArtist ? (splitArtists(meta.entity.name).length > 1 ? splitArtists(meta.entity.name) : meta.entity.name.split('-dhe-')) : [];
    if (parts.length > 1) {
      for (const part of parts) {
        const ps = artistSlug(part);
        if (ps && (await entityEvents('artist', ps)).length) return { status: 301, location: `/artist/${ps}` };
      }
    }
    const slug = isArtist ? artistSlug(meta.entity.name) : venueSlug(meta.entity.name);
    if (!slug) return notFoundPage();
    if (slug !== meta.entity.name) return { status: 301, location: `/${meta.entity.kind}/${slug}` };
  }
  const base = await indexHtml();
  if (!base) return null;
  const url = `${SITE}${meta.path}`;
  let h = base.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/, () => `<link rel="canonical" href="${esc(url)}" />`)
    .replace(/<meta property="og:url" content="[^"]*"\s*\/?>/, () => `<meta property="og:url" content="${esc(url)}" />`);
  const setTitle = (t) => {
    h = h.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(t)}</title>`)
      .replace(/<meta property="og:title" content="[^"]*"\s*\/?>/, () => `<meta property="og:title" content="${esc(t)}" />`)
      .replace(/<meta name="twitter:title" content="[^"]*"\s*\/?>/, () => `<meta name="twitter:title" content="${esc(t)}" />`);
  };
  const setDesc = (d) => {
    h = h.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, () => `<meta name="description" content="${esc(d)}" />`)
      .replace(/<meta property="og:description" content="[^"]*"\s*\/?>/, () => `<meta property="og:description" content="${esc(d)}" />`)
      .replace(/<meta name="twitter:description" content="[^"]*"\s*\/?>/, () => `<meta name="twitter:description" content="${esc(d)}" />`);
  };
  const setImage = (img) => {
    h = h.replace(/<meta property="og:image" content="[^"]*"\s*\/?>/, () => `<meta property="og:image" content="${esc(img)}" />`)
      .replace(/<meta property="og:image:width" content="[^"]*"\s*\/?>\s*/, '')
      .replace(/<meta property="og:image:height" content="[^"]*"\s*\/?>\s*/, '')
      .replace(/<meta name="twitter:image" content="[^"]*"\s*\/?>/, () => `<meta name="twitter:image" content="${esc(img)}" />`);
  };
  const addHead = (x) => { h = h.replace('</head>', () => `${x}\n</head>`); };
  const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
  if (meta.title) setTitle(meta.title);
  if (meta.description) setDesc(meta.description);
  if (meta.noindex) addHead('<meta name="robots" content="noindex" />');
  if (meta.alt !== undefined) {
    const sq = `${SITE}${meta.alt || '/'}`;
    const en = `${SITE}/en${meta.alt}`;
    addHead([['sq', sq], ['en', en], ['x-default', sq]].map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${esc(u)}" />`).join('\n'));
  }
  if (meta.lang === 'en') h = h.replace('<html lang="sq">', '<html lang="en">').replace('content="sq_AL"', 'content="en_GB"');
  if (meta.event) {
    const e = meta.event;
    if (meta.image) setImage(meta.image);
    h = setTagContent(h, /<meta property="og:type" content="[^"]*"\s*\/?>/, '<meta property="og:type" content="article" />');
    const cs = citySlugOf(e.city);
    const crumbs = [['Ku Dalim Sonte?', '/'], ...(cs ? [[e.city, `/${cs}`]] : []), ...(e.venue ? [[e.venue, `/lokali/${venueSlug(e.venue)}`]] : []), [e.name, eventPath(e)]];
    h = h.replace('<div id="root"></div>', () => `<div id="root">${eventBlock(e, related, meta.lang === "en")}</div>`);
    addHead(ld(eventSchema(e, SITE)).replace('<script ', '<script id="ld-event" '));
    addHead(ld(breadcrumbLd(crumbs)));
  }
  if (meta.entity) {
    const { kind, name } = meta.entity;
    const rows = await entityEvents(kind, name);
    if (!rows.length) return notFoundPage();
    const em = entityMeta(kind, name, rows);
    setTitle(em.title);
    setDesc(em.description);
    if (kind === 'artist' && !artistQualifies(name, rows)) addHead('<meta name="robots" content="noindex" />');
    const img = em.upcoming.find((e) => /^https:\/\//.test(e.image || ''))?.image || rows.find((e) => /^https:\/\//.test(e.image || ''))?.image;
    if (img) setImage(img);
    h = h.replace('<div id="root"></div>', () => `<div id="root">${em.block}</div>`);
    addHead(eventsJsonLd(em.upcoming));
    const city = mostCommon(rows.map((e) => e.city));
    const cs = citySlugOf(city);
    addHead(ld(breadcrumbLd([['Ku Dalim Sonte?', '/'], ...(cs ? [[city, `/${cs}`]] : []), [kind === 'lokali' ? mostCommon(rows.map((e) => e.venue)) : name, `/${kind}/${name}`]])));
    if (kind === 'artist') {
      const disp = mostCommon(rows.flatMap((e) => splitArtists(e.artists)).filter((a) => artistSlug(a) === name)) || name;
      // Vetëm të dhëna që i kemi: emri, faqja dhe eventet ku performon (pa biografi të shpikur).
      addHead(ld({ '@context': 'https://schema.org', '@type': performerType(disp), name: disp, url: `${SITE}/artist/${name}`, ...(img ? { image: img } : {}) }));
    }
    if (kind === 'lokali') {
      const pick = (f) => rows.find((e) => e[f])?.[f] || '';
      const vname = mostCommon(rows.map((e) => e.venue));
      const lat = rows.find((e) => typeof e.lat === 'number')?.lat;
      const lng = rows.find((e) => typeof e.lng === 'number')?.lng;
      // Vetëm të dhëna që i kemi nga eventet (pa shpikur orare apo vlerësime).
      addHead(ld({
        '@context': 'https://schema.org', '@type': 'LocalBusiness', name: vname, url: `${SITE}/lokali/${name}`,
        address: { '@type': 'PostalAddress', ...(pick('address') ? { streetAddress: pick('address') } : {}), addressLocality: city, addressCountry: 'AL' },
        ...(pick('phone') ? { telephone: pick('phone') } : {}),
        ...(typeof lat === 'number' && typeof lng === 'number' ? { geo: { '@type': 'GeoCoordinates', latitude: lat, longitude: lng } } : {}),
        ...(img ? { image: img } : {}),
        ...(pick('instagram') ? { sameAs: [`https://www.instagram.com/${String(pick('instagram')).replace(/^@/, '')}/`] } : {}),
      }));
    }
  }
  if (meta.nye) {
    const rows = (await allEvents()).filter((e) => e.date === '2026-12-31').sort((a, b) => a.city.localeCompare(b.city) || String(a.time || '99').localeCompare(String(b.time || '99')));
    const byCity = new Map();
    for (const e of rows) byCity.set(e.city, [...(byCity.get(e.city) || []), e]);
    const sections = [...byCity.entries()].sort((a, b) => b[1].length - a[1].length).map(([c, list]) =>
      `<h2>31 dhjetor në ${esc(c)} (${list.length})</h2><ul>${list.map((e) => `<li><a href="${eventPath(e)}">${esc(e.name)}</a> — ${venueLink(e.venue)}${e.time ? ' · ' + esc(String(e.time).slice(0, 5)) : ''}${e.artists ? ' · ' + artistLinks(e.artists) : ''}${e.price ? ' · ' + esc(e.price) : ''}</li>`).join('')}</ul>`).join('');
    meta.block = `<main style="${BLOCK_STYLE}"><h1>Ku dalim 31 dhjetor 2026? Festat e Vitit të Ri në Shqipëri</h1>
<p>${rows.length} festa në ${byCity.size} qytete, të publikuara nga lokalet: artistët, ora, çmimi dhe rezervimi me një mesazh në WhatsApp.</p>${sections}
<p><a href="/">Eventet sonte</a> · <a href="/kuiz">Kuizi: çfarë tipi nate je?</a></p></main>`;
    if (rows.length) addHead(eventsJsonLd(rows));
    addHead(ld(breadcrumbLd([['Ku Dalim Sonte?', '/'], ['31 dhjetor', '/31-dhjetor']])));
  }
  if (meta.block) h = h.replace('<div id="root"></div>', () => `<div id="root">${meta.block}</div>`);
  if (meta.events) {
    const rows = await upcomingEvents(meta.events.city);
    // Qytet pa asnjë event të ardhshëm dhe pa evente në 60 ditët e fundit → s'indeksohet (faqe e hollë).
    if (meta.events.city && !rows.length) {
      const recent = (await allEvents()).some((e) => e.city === meta.events.city && daysAgo(e.date) <= 60);
      if (!recent) addHead('<meta name="robots" content="noindex" />');
    }
    const cities = await activeCityList();
    h = h.replace('<div id="root"></div>', () => `<div id="root">${ssrBlock(rows, meta.events.city, meta.lang, cities)}</div>`);
    addHead(eventsJsonLd(rows));
    if (meta.events.city) {
      const en = meta.lang === 'en';
      addHead(ld(breadcrumbLd([[en ? 'Ku Dalim Sonte? (EN)' : 'Ku Dalim Sonte?', en ? '/en' : '/'], [meta.events.city, meta.path]])));
    }
  }
  return { status: 200, html: h };
}

async function serveStatic(req, res, pathname, eventId) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return res.status(400).end(); }
  const file = path.join(DIST, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!file.startsWith(DIST)) return res.status(403).end();
  const isAsset = pathname.startsWith('/assets/');
  if (pathname !== '/' && (await serveFile(res, file, isAsset ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'))) return;
  if (!path.extname(pathname) || pathname === '/') {
    const page = (await pageHtml(pathname, eventId)) || (await notFoundPage());
    if (page.status === 301) {
      res.setHeader('Location', page.location);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.status(301).end();
    }
    res.statusCode = page.status;
    res.setHeader('Content-Type', MIME['.html']);
    res.setHeader('Cache-Control', 'no-cache');
    return res.end(page.html);
  }
  res.status(404).send('Not found');
}

const server = http.createServer(async (req, res) => {
  enhance(res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p === '/healthz') return res.status(200).json({ ok: true });
    // Një URL e vetme për çdo faqe: /tirane/ → /tirane (pa zinxhirë dhe pa dublikime).
    if (req.method === 'GET' && p.length > 1 && p.endsWith('/') && !p.startsWith('/api/') && !p.startsWith('/rest/') && !p.startsWith('/storage/')) {
      res.setHeader('Location', p.replace(/\/+$/, '') + url.search);
      return res.status(301).end();
    }
    let m;
    if (p === '/api/site-stats') {
      if (!(await requireAdmin(req, res))) return;
      return res.status(200).json(statsSummary(Number(url.searchParams.get('days')) || 30));
    }
    if (p === '/api/hit' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse((await readBody(req, 2048)).toString('utf8') || '{}'); } catch {}
      try { recordHit(req, body, getClientIp(req)); } catch {}
      return res.status(204).end();
    }
    if (p === '/api/import-image' && req.method === 'POST') return await importImage(req, res);
    if ((m = /^\/api\/([a-z-]+)\/?$/.exec(p))) return await runApi(m[1], req, res, url);
    if ((m = /^\/e\/([^/]+)$/.exec(p))) return await runApi('share', req, res, url, { id: decodeURIComponent(m[1]) });
    if ((m = /^\/v\/([^/]+)$/.exec(p))) return await runApi('share', req, res, url, { poll: decodeURIComponent(m[1]) });
    if (p === '/sitemap.xml') return await runApi('sitemap', req, res, url);
    if (p.startsWith('/rest/v1/')) return await proxyRest(req, res, url);
    if ((m = /^\/storage\/v1\/object\/event-images\/([^/]+)$/.exec(p)) && req.method === 'POST') return await uploadImage(req, res, m[1]);
    if ((m = /^\/storage\/v1\/object\/public\/event-images\/([^/]+)$/.exec(p))) {
      if (NAME_RE.test(m[1]) && (await serveFile(res, path.join(UPLOADS, BUCKET, m[1]), 'public, max-age=31536000, immutable'))) return;
      return res.status(404).json({ error: 'Not found' });
    }
    if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
    return await serveStatic(req, res, p, url.searchParams.get('event'));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ error: 'Gabim në server' });
    else res.end();
  }
});

initStats(UPLOADS);
// ---------- IndexNow: njofton Bing (dhe motorët partnerë: Yandex, Seznam…) për eventet e reja/ndryshuara ----------
// Çelësi është publik (public/66469795f77412499a43ee533a61e6cc.txt) siç e kërkon protokolli. Çdo 20 min krahasojmë eventet e ardhshme me
// ato të njoftuara më parë (skedar në volumin e ngarkimeve) dhe dërgojmë vetëm URL-të e reja ose të ndryshuara.
const INDEXNOW_KEY = '8711dc5103304345ab119325f827d60f';
const INDEXNOW_FILE = path.join(UPLOADS, '.indexnow.json');
async function indexNowTick() {
  if (!/^https:\/\/(www\.)?dalimsonte\.com$/.test(SITE)) return; // vetëm në production
  try {
    let seen = {};
    try { seen = JSON.parse(await fsp.readFile(INDEXNOW_FILE, 'utf8')); } catch {}
    const today = todayYMD();
    const rows = (await allEvents()).filter((e) => e.date >= today);
    if (!rows.length) return;
    const fresh = [];
    const next = {};
    for (const e of rows) {
      const u = `${SITE}${eventPath(e)}`;
      const sig = [e.name, e.venue, e.date, e.time, e.artists, e.price, e.image].join('|');
      next[u] = sig;
      if (seen[u] !== sig) fresh.push(u);
    }
    if (!fresh.length) return;
    // Faqet e listave ndryshojnë bashkë me eventet
    const urlList = [...new Set([`${SITE}/`, ...rows.map((e) => `${SITE}/${citySlugOf(e.city)}`).filter((u) => !u.endsWith('/')), ...fresh])].slice(0, 9000);
    const r = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(SITE).host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList }),
    });
    if (r.ok || r.status === 202) {
      await fsp.mkdir(UPLOADS, { recursive: true });
      await fsp.writeFile(INDEXNOW_FILE, JSON.stringify(next));
    }
    console.log(`IndexNow: ${urlList.length} URL → ${r.status}`);
  } catch (err) {
    console.log('IndexNow gabim:', err?.message || err);
  }
}
setTimeout(indexNowTick, 60_000);
setInterval(indexNowTick, 20 * 60_000);

server.listen(PORT, () => console.log(`Ku Dalim Sonte në portën ${PORT}`));

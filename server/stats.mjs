// Statistika të thjeshta e private të vizitave (pa cookies, pa shërbime të jashtme).
// Numëron hapjet e faqeve HTML; vizitorët unikë llogariten me një hash ditor (IP+UA+kripë
// që ndryshon çdo ditë), që nuk ruhet. Ruhet në një skedar JSON në volumin /data.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|headless|lighthouse|monitor|uptime/i;
const KEEP_DAYS = 120;
let FILE = null;
let data = { days: {} };
let todaySet = { day: '', ids: new Set(), salt: '' };
let dirty = false;

const tiranaDay = (d = new Date()) => new Date(d.getTime() + 3600_000).toISOString().slice(0, 10);
const inc = (o, k, n = 1) => { if (k) o[k] = (o[k] || 0) + n; };

export function initStats(dir) {
  FILE = path.join(dir, '_stats', 'stats.json');
  try { data = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (!data.days) data = { days: {} }; } catch {}
  setInterval(flush, 60_000).unref();
}

async function flush() {
  if (!dirty || !FILE) return;
  dirty = false;
  const keys = Object.keys(data.days).sort();
  while (keys.length > KEEP_DAYS) delete data.days[keys.shift()];
  await fsp.mkdir(path.dirname(FILE), { recursive: true });
  await fsp.writeFile(FILE + '.tmp', JSON.stringify(data));
  await fsp.rename(FILE + '.tmp', FILE);
}

function sourceOf(url, referer, host) {
  const utm = url.searchParams.get('utm_source');
  if (utm) return utm.toLowerCase().slice(0, 30);
  if (!referer) return 'direkt';
  try {
    const h = new URL(referer).hostname.replace(/^www\./, '').replace(/^(l|m|lm)\./, '');
    if (host && h === host.replace(/^www\./, '')) return null; // navigim brenda faqes
    if (/google\./.test(h)) return 'google';
    if (/bing\.com|duckduckgo|yahoo/.test(h)) return 'bing/ddg/yahoo';
    if (/instagram/.test(h)) return 'instagram';
    if (/facebook|fb\.com/.test(h)) return 'facebook';
    if (/tiktok/.test(h)) return 'tiktok';
    if (/chatgpt|openai|perplexity|gemini|claude/.test(h)) return 'AI';
    return h.slice(0, 40);
  } catch { return 'direkt'; }
}

export function recordView(req, url, ip) {
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || BOT_RE.test(ua)) return;
  const host = String(req.headers.host || '');
  const day = tiranaDay();
  if (todaySet.day !== day) todaySet = { day, ids: new Set(), salt: crypto.randomBytes(16).toString('hex') };
  const id = crypto.createHash('sha256').update(todaySet.salt + ip + ua).digest('hex').slice(0, 16);
  const d = (data.days[day] ||= { views: 0, visitors: 0, sources: {}, pages: {}, devices: {} });
  d.views++;
  if (!todaySet.ids.has(id)) {
    todaySet.ids.add(id);
    d.visitors++;
    inc(d.sources, sourceOf(url, req.headers.referer, host) || 'direkt');
    inc(d.devices, /mobile|android|iphone/i.test(ua) ? 'telefon' : 'kompjuter');
  }
  let p = url.pathname;
  if (url.searchParams.get('event')) p = '/ (event)';
  try { p = decodeURIComponent(p); } catch {}
  inc(d.pages, p.slice(0, 60));
  dirty = true;
}

export function statsSummary(days = 30) {
  const keys = Object.keys(data.days).sort().slice(-days);
  const total = { views: 0, visitors: 0, sources: {}, pages: {}, devices: {} };
  const series = keys.map((k) => {
    const d = data.days[k];
    total.views += d.views; total.visitors += d.visitors;
    for (const f of ['sources', 'pages', 'devices']) for (const [x, n] of Object.entries(d[f] || {})) inc(total[f], x, n);
    return { day: k, views: d.views, visitors: d.visitors };
  });
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
  const today = data.days[tiranaDay()] || { views: 0, visitors: 0 };
  return {
    today: { views: today.views, visitors: today.visitors },
    total: { views: total.views, visitors: total.visitors },
    series, sources: top(total.sources, 10), pages: top(total.pages, 10), devices: top(total.devices, 3),
  };
}

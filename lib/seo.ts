// Page title / description / canonical / JSON-LD for a single-page app.
// Google renders JavaScript, so these count for search results; social
// previews (WhatsApp, Facebook) use the server-rendered /e/<id> pages instead.
import type { AppEvent } from '../types';
import { SITE_URL } from '../shared/constants.js';

export const DEFAULT_TITLE = 'Ku Dalim Sonte? — Evente, festa dhe koncerte sonte në Shqipëri';
export const DEFAULT_DESC =
  'Gjej ku të dalësh sonte: festa, koncerte dhe evente në Tiranë, Durrës, Vlorë, Sarandë e më shumë. Rezervo me një mesazh në WhatsApp.';

function setTag(selector: string, create: () => HTMLElement, attr: string, value: string) {
  let el = document.head.querySelector(selector) as HTMLElement | null;
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

export function setMeta({ title, description, path }: { title?: string; description?: string; path?: string }) {
  const t = title || DEFAULT_TITLE;
  const d = description || DEFAULT_DESC;
  document.title = t;
  const meta = (name: string, prop = false) => () => {
    const m = document.createElement('meta');
    m.setAttribute(prop ? 'property' : 'name', name);
    return m;
  };
  setTag('meta[name="description"]', meta('description'), 'content', d);
  setTag('meta[property="og:title"]', meta('og:title', true), 'content', t);
  setTag('meta[property="og:description"]', meta('og:description', true), 'content', d);
  const url = `${SITE_URL}${path ?? window.location.pathname}`;
  setTag('link[rel="canonical"]', () => {
    const l = document.createElement('link');
    l.rel = 'canonical';
    return l;
  }, 'href', url);
  setTag('meta[property="og:url"]', meta('og:url', true), 'content', url);
}

export function setJsonLd(id: string, data: object | null) {
  const existing = document.getElementById(id);
  if (!data) {
    existing?.remove();
    return;
  }
  const el = existing || document.createElement('script');
  el.id = id;
  (el as HTMLScriptElement).type = 'application/ld+json';
  el.textContent = JSON.stringify(data);
  if (!existing) document.head.appendChild(el);
}

/** schema.org Event — lets Google show the event in its event listings. */
export function eventJsonLd(e: AppEvent) {
  const start = e.time ? `${e.date}T${e.time}:00+01:00` : e.date;
  const priceNum = Number(String(e.price || '').replace(/[^\d.]/g, '')) || 0;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.name,
    startDate: start,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: e.venue,
      address: { '@type': 'PostalAddress', addressLocality: e.city, addressCountry: 'AL', streetAddress: e.address || e.venue },
      ...(typeof e.lat === 'number' ? { geo: { '@type': 'GeoCoordinates', latitude: e.lat, longitude: e.lng } } : {}),
    },
    image: e.image ? [e.image] : undefined,
    description: (e.description || '').slice(0, 300),
    ...(e.artists ? { performer: e.artists.split(/,\s*/).map((n) => ({ '@type': 'PerformingGroup', name: n })) } : {}),
    offers: {
      '@type': 'Offer',
      url: `${SITE_URL}/e/${encodeURIComponent(e.id)}`,
      price: priceNum,
      priceCurrency: /€|eur/i.test(e.price || '') ? 'EUR' : 'ALL',
      availability: 'https://schema.org/InStock',
    },
    organizer: { '@type': 'Organization', name: e.venue },
  };
}

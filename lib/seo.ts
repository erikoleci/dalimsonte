// Page title / description / canonical / JSON-LD for a single-page app.
// Google renders JavaScript, so these count for search results; social
// previews (WhatsApp, Facebook) use the server-rendered /e/<id> pages instead.
import type { AppEvent } from '../types';
import { SITE_URL } from '../shared/constants.js';
import { eventSchema } from '../shared/event-schema.js';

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
  // Një link eventi (/?event=ID) mban canonical-in e vet edhe kur faqja pas tij rifreskon meta-n.
  const ev = new URLSearchParams(window.location.search).get('event');
  const url = `${SITE_URL}${path ?? (ev ? `${window.location.pathname}?event=${encodeURIComponent(ev)}` : window.location.pathname)}`;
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
  return eventSchema(e, SITE_URL);
}

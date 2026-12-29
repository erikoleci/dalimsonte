// schema.org/Event i plotë për Google (përdoret nga faqja, /e/:id dhe serveri).
// Fushat e rekomanduara: organizer, offers, endDate, performer. Asgjë e shpikur:
// çmimi vendoset vetëm kur dihet (numër ose "Falas"), performer vetëm kur ka artistë.

import { eventPath, venueSlug, artistSlug } from './slug.js';
import { splitArtists } from './concierge-text.js';

function priceInfo(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/falas|free|pa pages/i.test(s)) return { price: 0, priceCurrency: 'ALL' };
  // "2.000 lekë" / "1,500 ALL" = mijëshe (jo presje dhjetore); "7,5 €" = dhjetore.
  const m = s.replace(/\s/g, '').match(/(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)/);
  if (!m) return null; // p.sh. "Pyet te lokali"
  const raw2 = m[1];
  const price = /[.,]\d{3}(?:$|[.,])/.test(raw2) ? Number(raw2.replace(/[.,]/g, '')) : Number(raw2.replace(',', '.'));
  if (!Number.isFinite(price)) return null;
  return { price, priceCurrency: /€|eur/i.test(s) ? 'EUR' : /\$|usd/i.test(s) ? 'USD' : 'ALL' };
}

// Grup (duo, band) apo person: vetëm nga emri, pa supozime të tjera.
export function performerType(name) {
  return /\s(&|dhe|and|x|×)\s|\bband\b|\bduo\b|\borchestra|\borkest|\bgroup\b|\bgrupi\b/i.test(String(name)) ? 'PerformingGroup' : 'Person';
}

export function eventSchema(e, siteUrl) {
  const site = String(siteUrl || '').replace(/\/+$/, '');
  const time = e.time ? String(e.time).slice(0, 5) : '';
  // Data e eventit është "nata" (si në faqe): ora 00:00–05:59 bie në mëngjesin e ditës pasardhëse.
  // P.sh. 31.12 me orë 00:00 → 2027-01-01T00:00. Pa këtë, Google do ta shfaqte një ditë më herët.
  let day = e.date;
  if (time && /^0[0-5]:/.test(time) && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) {
    const d = new Date(`${e.date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); day = d.toISOString().slice(0, 10);
  }
  const startDate = time ? `${day}T${time}:00+01:00` : e.date;
  const url = `${site}${eventPath(e)}`; // canonical; /?event=<id> dhe /e/<id> bëjnë 301 këtu
  const venueUrl = `${site}/lokali/${venueSlug(e.venue || '')}`;
  const past = String(e.date || '') < new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const price = priceInfo(e.price);
  // validFrom = kur u publikua eventi te faqja (data e vërtetë, jo e shpikur).
  const created = e.createdAt || e.created_at;
  const validFrom = created && !Number.isNaN(Date.parse(created)) ? new Date(created).toISOString() : null;
  const images = [...new Set([e.image, ...(e.gallery_urls || e.gallery || [])].filter((u) => /^https?:\/\//.test(u || '')))].slice(0, 4);
  const artists = splitArtists(e.artists);
  const place = {
    '@type': 'Place',
    name: e.venue,
    address: { '@type': 'PostalAddress', streetAddress: e.address || e.venue, addressLocality: e.city, addressCountry: 'AL' },
    ...(typeof e.lat === 'number' && typeof e.lng === 'number' ? { geo: { '@type': 'GeoCoordinates', latitude: e.lat, longitude: e.lng } } : {}),
  };
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.name,
    url,
    startDate, // endDate nuk vendoset: lokalet nuk e japin orën e mbarimit dhe nuk e shpikim
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: place,
    ...(images.length ? { image: images } : {}),
    description: String(e.description || `${e.name} te ${e.venue}, ${e.city}.`).slice(0, 300),
    organizer: { '@type': 'Organization', name: e.venue, url: venueUrl },
    ...(artists.length
      ? { performer: artists.map((name) => ({ '@type': performerType(name), name, url: `${site}/artist/${artistSlug(name)}` })) }
      : {}),
    // Google e do gjithmonë fushën offers; eventi i kaluar thjesht s'paraqitet më "në shitje".
    offers: {
      '@type': 'Offer',
      url,
      ...(past ? {} : { availability: 'https://schema.org/InStock' }),
      ...(validFrom ? { validFrom } : {}),
      ...(price || {}),
    },
  };
}

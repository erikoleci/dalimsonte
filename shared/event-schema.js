// schema.org/Event i plotë për Google (përdoret nga faqja, /e/:id dhe serveri).
// Fushat e rekomanduara: organizer, offers, endDate, performer. Asgjë e shpikur:
// çmimi vendoset vetëm kur dihet (numër ose "Falas"), performer vetëm kur ka artistë.

import { eventPath, venueSlug, artistSlug } from './slug.js';

function priceInfo(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/falas|free|pa pages/i.test(s)) return { price: 0, priceCurrency: 'ALL' };
  const m = s.replace(/\s/g, '').match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null; // p.sh. "Pyet te lokali"
  const price = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(price)) return null;
  return { price, priceCurrency: /€|eur/i.test(s) ? 'EUR' : /\$|usd/i.test(s) ? 'USD' : 'ALL' };
}

export function eventSchema(e, siteUrl) {
  const site = String(siteUrl || '').replace(/\/+$/, '');
  const time = e.time ? String(e.time).slice(0, 5) : '';
  const startDate = time ? `${e.date}T${time}:00+01:00` : e.date;
  // Mbarimi: lokalet nuk e japin orën e mbarimit, prandaj vendoset vetëm data (pa orë të shpikur).
  const endDate = e.date;
  const url = `${site}${eventPath(e)}`; // canonical; /?event=<id> dhe /e/<id> bëjnë 301 këtu
  const venueUrl = `${site}/lokali/${venueSlug(e.venue || '')}`;
  const past = String(e.date || '') < new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const price = priceInfo(e.price);
  // validFrom = kur u publikua eventi te faqja (data e vërtetë, jo e shpikur).
  const created = e.createdAt || e.created_at;
  const validFrom = created && !Number.isNaN(Date.parse(created)) ? new Date(created).toISOString() : null;
  const images = [...new Set([e.image, ...(e.gallery_urls || e.gallery || [])].filter((u) => /^https?:\/\//.test(u || '')))].slice(0, 4);
  const artists = String(e.artists || '').split(',').map((s) => s.trim()).filter(Boolean);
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
    startDate,
    endDate,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: place,
    ...(images.length ? { image: images } : {}),
    description: String(e.description || `${e.name} te ${e.venue}, ${e.city}.`).slice(0, 300),
    organizer: { '@type': 'Organization', name: e.venue, url: venueUrl },
    ...(artists.length
      ? { performer: artists.map((name) => ({ '@type': 'PerformingGroup', name, url: `${site}/artist/${artistSlug(name)}` })) }
      : {}),
    // Eventi i kaluar s'ka më ofertë "në shitje".
    ...(past
      ? {}
      : {
          offers: {
            '@type': 'Offer',
            url,
            availability: 'https://schema.org/InStock',
            ...(validFrom ? { validFrom } : {}),
            ...(price || {}),
          },
        }),
  };
}

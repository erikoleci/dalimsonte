// URL të pastra për eventet, lokalet dhe artistët (pa ndryshuar databazën).
// - Eventi: /event/<emri>-<qyteti>-<dd>-<muaji>-<viti>-<8 shkronjat e para të ID-së>
//   ID-ja (UUID) mbetet çelësi; pjesa me fjalë është vetëm për njerëzit dhe Google.
// - Lokali: /lokali/<slug>, artisti: /artist/<slug>. Emrat e vjetër me hapësira bëjnë 301 këtu.

const MAP = { ë: 'e', Ë: 'e', ç: 'c', Ç: 'c', ß: 'ss', æ: 'ae', ø: 'o', đ: 'd', ł: 'l' };
const MONTHS_SQ = ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nentor', 'dhjetor'];

export function slugify(text, max = 70) {
  let s = String(text || '')
    .replace(/\([^)]*\)/g, ' ') // "(sheshi i qytetit)" s'hyn në URL
    .replace(/[ëËçÇßæøđł]/g, (c) => MAP[c] || c)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’‘`´"“”]/g, '') // n’Fest -> nfest
    .replace(/&/g, ' dhe ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length > max) s = s.slice(0, max).replace(/-[^-]*$/, '') || s.slice(0, max);
  return s;
}

// I njëjti lokal me emra të ndryshëm në evente → një faqe e vetme.
export const VENUE_ALIASES = {
  volt: 'volt-club',
  'volt-club-tirana': 'volt-club',
  'magic-club-tirana': 'magic-club',
  'escape-club': 'escape-premium-club',
  'cinco-club-tirana': 'cinco-club',
  'fog-tirana': 'fog-tirana-rooftop',
  'colony-club-vlore': 'colony-club',
  'new-artist-don-bosko': 'artisti-lounge-don-bosko',
  'shkodra-n-fest': 'shkodra-nfest',
};

export function venueSlug(name) {
  const s = slugify(name, 60);
  return VENUE_ALIASES[s] || s;
}

export function artistSlug(name) {
  return slugify(name, 60);
}

export function eventSlug(e) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(e?.date || ''));
  const when = m ? `${Number(m[3])}-${MONTHS_SQ[Number(m[2]) - 1]}-${m[1]}` : '';
  const name = slugify(e?.name, 55);
  const city = slugify(e?.city, 20);
  const base = [name, name.includes(city) ? '' : city, when].filter(Boolean).join('-');
  return `${base}-${String(e?.id || '').slice(0, 8).toLowerCase()}`;
}

export function eventPath(e) {
  return `/event/${eventSlug(e)}`;
}

// "…-a50e68a1" → "a50e68a1" (8 shkronjat e para të UUID-së)
export function eventKeyFromSlug(slug) {
  const m = /(?:^|-)([0-9a-f]{8})$/.exec(String(slug || '').toLowerCase());
  return m ? m[1] : null;
}

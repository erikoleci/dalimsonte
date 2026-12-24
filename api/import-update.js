// Ndryshim i kufizuar i eventeve për importin automatik të pronarit (x-import-token):
// lejon vetëm fotot (nga storage-i ynë) dhe disa fusha teksti. Nuk prek statusin,
// Diamond-in, numëruesit apo fshirjen — ato mbeten vetëm te paneli i adminit.
import { enforceRateLimit, hasImportToken, requirePost, sbWriteTolerant } from './_lib/security.js';
import { validateEventInput } from './_lib/events.js';

const ID_RE = /^[a-zA-Z0-9-]{8,64}$/;
const ALLOWED = ['gallery', 'name', 'artists', 'time', 'price', 'description', 'venue', 'address'];

export default async function handler(req, res) {
  if (!requirePost(req, res)) return;
  if (!(await hasImportToken(req).catch(() => false))) return res.status(401).json({ error: 'Pa autorizim' });
  if (!(await enforceRateLimit(req, res, { windowMs: 60 * 60 * 1000, max: 120, bucket: 'import-update' }))) return;
  try {
    const { id, updates = {} } = req.body || {};
    if (!ID_RE.test(String(id || ''))) return res.status(400).json({ error: 'ID e pavlefshme' });
    const input = Object.fromEntries(Object.entries(updates).filter(([k]) => ALLOWED.includes(k)));
    const { row, error } = validateEventInput(input, { partial: true });
    if (error) return res.status(400).json({ error });
    if (row.gallery_urls) row.image = row.gallery_urls[0] || null;
    if (!Object.keys(row).length) return res.status(400).json({ error: 'Asgjë për të ndryshuar' });
    await sbWriteTolerant(`events?id=eq.${encodeURIComponent(id)}`, 'PATCH', row);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('import-update error:', err);
    return res.status(500).json({ error: 'Gabim në server' });
  }
}

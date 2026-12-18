// Offline collector: serves the two Nike ads captured from the original site. Lets the whole pipeline run with no keys.
import fs from 'node:fs';
import { config } from '../config.js';

let cache;
const load = () => (cache ||= JSON.parse(fs.readFileSync(config.replayFile, 'utf8')).ads);

export async function resolvePage(target) {
  const name = (target.name || '').toLowerCase();
  if (target.kind === 'page_id' && target.pageId === '15087023444') return { pageId: target.pageId, name: 'Nike' };
  if (/nike/.test(name)) return { pageId: '15087023444', name: 'Nike' };
  throw new Error(`Offline demo mode only knows "Nike". Set SCRAPECREATORS_API_KEY to search "${target.label}".`);
}
export async function* fetchAds({ limit }) {
  const ads = load();
  for (const ad of ads.slice(0, limit > 0 ? limit : ads.length)) yield { __normalized: structuredClone(ad) };
}
export async function fetchOne() { throw new Error('Single-ad lookup needs SCRAPECREATORS_API_KEY'); }

// Offline collector: the two Nike ads from the original's built-in replay, so the app runs with no API keys.
import fs from 'node:fs';
import { config } from '../config.js';
import { CollectorError } from './scrapecreators.js';

const AD_KEYS = ['ad_id', 'brand', 'page_id', 'page_avatar', 'format', 'body', 'headline', 'link_description', 'cta_button',
  'landing_url', 'image_urls', 'video_thumbnail_url', 'video_url', 'variant_count', 'days_running', 'card_count',
  'ad_library_url', 'is_active'];
const NIKE = '15087023444';

let cache;
const ads = () => (cache ||= JSON.parse(fs.readFileSync(config.replayFile, 'utf8')).ads
  .map(a => Object.fromEntries(AD_KEYS.map(k => [k, k === 'is_active' ? true : a[k] ?? null]))));

export async function resolvePage(target) {
  if ((target.kind === 'page_id' && target.pageId === NIKE) || /nike/i.test(target.name || '')) return { pageId: NIKE, name: 'Nike' };
  throw new CollectorError(`Offline demo mode only knows "Nike". Set SCRAPECREATORS_API_KEY to search "${target.label}".`);
}
export async function fetchAdsPage({ pageId }) {
  return { ads: pageId === NIKE ? ads().map(a => ({ __normalized: structuredClone(a) })) : [], cursor: null };
}
export async function fetchOne() { throw new CollectorError('Looking up a single ad needs SCRAPECREATORS_API_KEY'); }

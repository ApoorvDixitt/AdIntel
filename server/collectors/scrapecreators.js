// Meta Ad Library via the ScrapeCreators API (https://docs.scrapecreators.com), the collector this rebuild uses.
// The original's vendor is inferred, not observed: its raw fields (collation_count, publisher_platform, snapshot.cta_text,
// page_profile_picture_url) match this API, and OpenRouter publishes a Jev + ScrapeCreators cookbook.
import { config } from '../config.js';

export class CollectorError extends Error {}

async function api(path, params) {
  const url = new URL(config.scrapeBase + path);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'x-api-key': config.scrapeKey }, signal: AbortSignal.timeout(60_000) });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new CollectorError(`ScrapeCreators ${path} returned non-JSON (HTTP ${res.status})`); }
  if (!res.ok || json.success === false)
    throw new CollectorError(`ScrapeCreators ${path} failed (HTTP ${res.status}): ${json.message || json.error || text.slice(0, 160)}`);
  return json;
}

const countryParam = c => (c === 'ALL' ? undefined : c);

/** Name / page link -> {pageId, name}. Picks an exact alias or name match, else the most-liked page. */
export async function resolvePage(target) {
  if (target.kind === 'page_id') return { pageId: target.pageId, name: null };
  const { searchResults = [] } = await api('/v1/facebook/adLibrary/search/companies', { query: target.name });
  if (!searchResults.length) throw new CollectorError(`No Meta advertiser found for "${target.name}"`);
  const want = (target.exactAlias || target.name).toLowerCase();
  const hit = searchResults.find(r => String(r.page_alias || '').toLowerCase() === want)
    || searchResults.find(r => String(r.name || '').toLowerCase() === want)
    || [...searchResults].sort((a, b) => (b.likes || 0) - (a.likes || 0))[0];
  return { pageId: String(hit.page_id), name: hit.name };
}

/** One page of active ads. Returns {ads: raw[], cursor|null}. */
export async function fetchAdsPage({ pageId, country, cursor }) {
  const page = await api('/v1/facebook/adLibrary/company/ads', { pageId, country: countryParam(country), status: 'ACTIVE', cursor });
  const ads = page.results || [];
  return { ads, cursor: ads.length && page.cursor ? page.cursor : null };
}

export async function fetchOne(adId, country) {
  const ad = await api('/v1/facebook/adLibrary/ad', { id: adId, country: countryParam(country) });
  return ad.snapshot ? ad : ad.results?.[0] || ad;
}

/** Raw Ad Library record -> the ad object the live original returns (same keys, same order). */
export function normalizeAd(raw, now = Date.now()) {
  const s = raw.snapshot || {};
  const cards = s.cards || [];
  const images = [
    ...(s.images || []).map(i => i.original_image_url || i.resized_image_url),
    ...cards.map(c => c.original_image_url || c.resized_image_url || c.video_preview_image_url),
  ].filter(Boolean);
  const video = (s.videos || [])[0] || cards.find(c => c.video_hd_url || c.video_sd_url) || {};
  const id = String(raw.ad_archive_id || raw.ad_id);
  const start = raw.start_date ?? null;
  return {
    ad_id: id,
    brand: raw.page_name || s.page_name || '',
    page_id: String(raw.page_id || s.page_id || ''),
    page_avatar: s.page_profile_picture_url || null,
    format: String(s.display_format || 'ad').toLowerCase(),
    body: s.body?.text ?? cards[0]?.body ?? null,
    headline: s.title ?? cards[0]?.title ?? null,
    link_description: s.link_description ?? cards[0]?.link_description ?? null,
    cta_button: s.cta_text ?? cards[0]?.cta_text ?? null,
    landing_url: s.link_url ?? cards[0]?.link_url ?? null,
    image_urls: [...new Set(images)],
    video_thumbnail_url: video.video_preview_image_url || null,
    video_url: video.video_hd_url || video.video_sd_url || null,
    variant_count: raw.collation_count > 1 ? raw.collation_count : null,
    days_running: start ? Math.max(0, Math.floor((now / 1000 - start) / 86400)) : null,
    card_count: cards.length || null,
    ad_library_url: `https://www.facebook.com/ads/library/?id=${id}`,
    is_active: raw.is_active ?? true,
  };
}

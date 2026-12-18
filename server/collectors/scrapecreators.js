// Meta Ad Library collector backed by the ScrapeCreators API (https://docs.scrapecreators.com).
// The original's ad fields (collation_count -> variant_count, snapshot.cta_text -> cta_button, publisher_platform,
// page_profile_picture_url -> page_avatar) match that response shape. That vendor is an inference, not an observation.
import { config } from '../config.js';

async function api(path, params) {
  const url = new URL(config.scrapeBase + path);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'x-api-key': config.scrapeKey }, signal: AbortSignal.timeout(60000) });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`ScrapeCreators ${path} returned non-JSON (HTTP ${res.status})`); }
  if (!res.ok || json.success === false)
    throw new Error(`ScrapeCreators ${path} failed (HTTP ${res.status}): ${json.message || json.error || text.slice(0, 160)}`);
  return json;
}

export async function resolvePage(target) {
  if (target.kind === 'page_id') return { pageId: target.pageId, name: null };
  const { searchResults = [] } = await api('/v1/facebook/adLibrary/search/companies', { query: target.name });
  if (!searchResults.length) throw new Error(`No Meta advertiser found for "${target.name}"`);
  const want = (target.exactAlias || target.name).toLowerCase();
  const hit = searchResults.find(r => String(r.page_alias || '').toLowerCase() === want)
    || searchResults.find(r => String(r.name || '').toLowerCase() === want)
    || [...searchResults].sort((a, b) => (b.likes || 0) - (a.likes || 0))[0];
  return { pageId: String(hit.page_id), name: hit.name };
}

/** Yields raw Ad Library records for one page until `limit` (0 = up to maxAdsPerBrand) or the pages run out. */
export async function* fetchAds({ pageId, country, limit }) {
  const cap = limit > 0 ? limit : config.maxAdsPerBrand;
  let cursor, seen = 0;
  do {
    const page = await api('/v1/facebook/adLibrary/company/ads', {
      pageId, country: country === 'ALL' ? undefined : country, status: 'ACTIVE', cursor,
    });
    for (const ad of page.results || []) {
      yield ad;
      if (++seen >= cap) return;
    }
    cursor = page.cursor;
    if (!(page.results || []).length) return;
  } while (cursor);
}

export async function fetchOne(adId, country) {
  const ad = await api('/v1/facebook/adLibrary/ad', { id: adId, country: country === 'ALL' ? undefined : country });
  return ad.snapshot ? ad : ad.results?.[0] || ad;
}

/** Raw Ad Library record -> the ad object the front end consumes. */
export function normalizeAd(raw, now = Date.now()) {
  const s = raw.snapshot || {};
  const cards = (s.cards || []).map(c => ({
    title: c.title ?? null, body: c.body ?? null, cta: c.cta_text ?? null,
    image: c.original_image_url || c.resized_image_url || c.video_preview_image_url || null,
  }));
  const images = (s.images || []).map(i => i.original_image_url || i.resized_image_url).filter(Boolean);
  const video = (s.videos || [])[0] || {};
  const imageUrls = [...new Set([...images, ...cards.map(c => c.image).filter(Boolean)])];
  const start = raw.start_date ?? null;
  const body = s.body?.text ?? cards[0]?.body ?? null;
  return {
    ad_id: String(raw.ad_archive_id || raw.ad_id), brand: raw.page_name || s.page_name || '', page_id: String(raw.page_id || s.page_id || ''),
    page_avatar: s.page_profile_picture_url || null,
    format: String(s.display_format || '').toLowerCase() || 'ad',
    body, headline: s.title ?? cards[0]?.title ?? null, link_description: s.link_description ?? null,
    cta_button: s.cta_text ?? null, landing_url: s.link_url ?? null, caption: s.caption ?? null,
    start_date: start, days_running: start ? Math.max(0, Math.floor((now / 1000 - start) / 86400)) : null,
    variant_count: raw.collation_count > 1 ? raw.collation_count : null,
    platforms: raw.publisher_platform || [], card_count: cards.length || null,
    is_dynamic_template: /^(DPA|DCO)$/i.test(s.display_format || '') || /\{\{.+\}\}/.test(body || ''),
    cards, image_urls: imageUrls, video_url: video.video_hd_url || video.video_sd_url || null,
    video_thumbnail_url: video.video_preview_image_url || null,
    ad_library_url: 'https://www.facebook.com/ads/library/?id=' + (raw.ad_archive_id || raw.ad_id),
    is_active: raw.is_active ?? true,
  };
}

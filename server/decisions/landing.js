// Landing-page check: read the ad's destination, then ask Jev whether the page keeps the ad's promise (second request).
// lp_status values and their labels are the original's (see /api/config lp_labels).
import { config } from '../config.js';
import { safeFetch } from '../lib/net.js';
import { decide } from './jev.js';
import { LANDING_QUESTIONS, THRESHOLDS } from './questions.js';
import { isCatalog } from './teardown.js';

const decode = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const strip = s => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const r2 = v => Math.round(v * 100) / 100;

export function destinationKind(url) {
  let h = '';
  try { h = new URL(url).hostname.replace(/^www\./, ''); } catch { return null; }
  if (/(^|\.)wa\.me$|whatsapp\.com$/.test(h)) return 'whatsapp';
  if (/(^|\.)m\.me$|messenger\.com$/.test(h)) return 'messenger';
  if (/play\.google\.com$|apps\.apple\.com$|itunes\.apple\.com$/.test(h)) return 'app_store';
  if (/(^|\.)instagram\.com$/.test(h)) return 'instagram';
  if (/(^|\.)(facebook\.com|fb\.me|fb\.com)$/.test(h)) return 'facebook';
  return null;
}

// Observed: https://www.nike.com/ -> true, https://www.nike.com/us/en_us -> false. Only the bare root counts.
export const isHomepage = url => { try { return ['', '/'].includes(new URL(url).pathname); } catch { return false; } };

export function extractPage(html) {
  const clean = html.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ');
  const title = strip((clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const headlines = [...clean.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)].map(m => strip(m[1])).filter(Boolean).slice(0, 8);
  return { title, headlines, text: strip(clean.replace(/<head[\s\S]*?<\/head>/i, ' ')).slice(0, 6000) };
}

/** Fields to merge into the row. `extra` carries cost/token/request increments for the caller. */
export async function checkLandingPage(ad) {
  const url = ad.landing_url;
  if (isCatalog(ad)) return { fields: { lp_status: 'catalog', lp_homepage: url ? isHomepage(url) : null } };
  if (!url) return { fields: { lp_status: 'no_url' } };
  const kind = destinationKind(url);
  if (kind) return { fields: { lp_status: 'not_a_web_page', lp_kind: kind } };
  const homepage = isHomepage(url);
  if (!config.landingPages) return { fields: { lp_status: 'no_url', lp_homepage: homepage } };

  let res;
  try {
    res = await safeFetch(url, { timeoutMs: config.landingTimeoutMs, maxRedirects: 6,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; AdIntel/1.0; +https://github.com)', accept: 'text/html,application/xhtml+xml' } });
  } catch (e) {
    return { fields: { lp_status: e.name === 'TimeoutError' ? 'timeout' : 'error', lp_homepage: homepage } };
  }
  if ([401, 403, 429, 503].includes(res.status)) return { fields: { lp_status: 'blocked', lp_homepage: homepage } };
  if (res.status >= 400) return { fields: { lp_status: 'error', lp_homepage: homepage } };
  if (!/html|xml/i.test(res.headers.get('content-type') || '')) return { fields: { lp_status: 'not_a_web_page', lp_homepage: homepage } };
  const page = extractPage(res.body.toString('utf8'));
  if (page.text.length < 200) return { fields: { lp_status: 'too_little_text', lp_homepage: homepage } };

  const base = { lp_status: 'ok', lp_homepage: homepage, lp_via: 'fetch', lp_title: page.title.slice(0, 200) || null, lp_headlines: page.headlines };
  const state = {
    ad: { advertiser: ad.brand, headline: ad.headline || null, body: ad.body || null, button: ad.cta_button || null },
    page: { url: res.url, title: page.title, headlines: page.headlines, text: page.text.slice(0, 4000) },
  };
  let d;
  try { d = await decide({ state, questions: LANDING_QUESTIONS }); }
  catch (e) { return { fields: { ...base, lp_status: 'analysis_error' }, error: e.message }; }
  const a = d.answers;
  const same = r2(a.lp_same_offer.noul), freeToPaid = r2(a.lp_free_to_paid.noul);
  return {
    fields: {
      ...base,
      lp_match: a.lp_match.choice,
      lp_same_offer: same,
      lp_headline_continues_hook: r2(a.lp_headline_continues_hook.noul),
      lp_free_to_paid: freeToPaid,
      // Code makes the decision from Jev's judgments. A homepage is not held to the ad's offer.
      mismatch: !homepage && (same < THRESHOLDS.no || freeToPaid > THRESHOLDS.yes || a.lp_match.choice === 'unrelated'),
    },
    cost: d.cost, tokens: d.inputTokens, requests: 1, judgments: Object.keys(LANDING_QUESTIONS).length,
  };
}

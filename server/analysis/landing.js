// Fetches an ad's destination page and judges whether it keeps the ad's promise.
import { config } from '../config.js';
import { safeFetch } from '../net.js';
import { LP_MATCH } from '../taxonomy.js';
import { chatJson } from './llm.js';

const decode = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ');
const strip = s => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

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
export const isHomepage = url => { try { return /^\/?([a-z]{2}([-_][a-z]{2})?\/?)*$/i.test(new URL(url).pathname) && !new URL(url).search; } catch { return false; } };

export function extractPage(html) {
  const clean = html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ');
  const title = strip((clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const headlines = [...clean.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)].map(m => strip(m[1])).filter(Boolean).slice(0, 8);
  return { title, headlines, text: strip(clean).slice(0, 6000) };
}

const tokens = s => new Set(String(s || '').toLowerCase().match(/[a-z0-9]{4,}/g) || []);
const overlap = (a, b) => { const A = tokens(a), B = tokens(b); if (!A.size) return 0.5; let n = 0; for (const t of A) if (B.has(t)) n++; return n / A.size; };

const SCHEMA = { type: 'object', additionalProperties: false, required: ['match', 'same_offer', 'headline_continues_hook', 'free_to_paid'],
  properties: { match: { type: 'string', enum: LP_MATCH }, same_offer: { type: 'number' }, headline_continues_hook: { type: 'number' }, free_to_paid: { type: 'number' } } };

/** Returns the lp_* fields for a row. `analysis` supplies the ad's offer_type for the heuristic path. */
export async function checkLandingPage(ad, offerType) {
  const base = { lp_homepage: null, lp_kind: null, lp_via: null, lp_title: null, lp_headlines: null };
  if (/^(dpa)$/.test(ad.format) || ad.is_dynamic_template) return { ...base, lp_status: 'catalog', lp_homepage: ad.landing_url ? isHomepage(ad.landing_url) : null };
  if (!ad.landing_url) return { ...base, lp_status: 'no_url' };
  const kind = destinationKind(ad.landing_url);
  if (kind) return { ...base, lp_status: 'not_a_web_page', lp_kind: kind };
  if (!config.landingPages) return { ...base, lp_status: 'no_url' };
  const homepage = isHomepage(ad.landing_url);
  let res;
  try {
    res = await safeFetch(ad.landing_url, { timeoutMs: config.landingTimeoutMs,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; AdIntelBot/1.0)', accept: 'text/html,application/xhtml+xml' } });
  } catch (e) {
    return { ...base, lp_homepage: homepage, lp_status: e.name === 'TimeoutError' ? 'timeout' : 'error' };
  }
  if ([401, 403, 429, 503].includes(res.status)) return { ...base, lp_homepage: homepage, lp_status: 'blocked' };
  if (res.status >= 400) return { ...base, lp_homepage: homepage, lp_status: 'error' };
  if (!/html|xml/i.test(res.headers.get('content-type') || '')) return { ...base, lp_homepage: homepage, lp_status: 'not_a_web_page' };
  const page = extractPage(res.body.toString('utf8'));
  if (page.text.length < 200) return { ...base, lp_homepage: homepage, lp_status: 'too_little_text' };
  const fields = { ...base, lp_homepage: homepage, lp_status: 'ok', lp_via: 'http', lp_title: page.title.slice(0, 200), lp_headlines: page.headlines };

  let same = overlap(`${ad.headline} ${ad.body}`, `${page.title} ${page.headlines.join(' ')} ${page.text}`);
  let hook = overlap(ad.body || ad.headline, `${page.title} ${page.headlines.join(' ')}`);
  let freeToPaid = /free/i.test(`${ad.body} ${ad.headline}`) && !/free/i.test(page.text.slice(0, 3000)) && /(price|buy|\$|₹|€|£|checkout)/i.test(page.text) ? 0.7 : 0.05;
  let match;
  let cost = 0, tokensUsed = 0;
  if (config.analyzer === 'openai') {
    try {
      const { data, cost: c, tokens: t } = await chatJson({ schemaName: 'landing_match', schema: SCHEMA, messages: [
        { role: 'system', content: 'Judge whether a landing page keeps the promise made by an ad. match: matches | details_differ | different_offer | unrelated. same_offer, headline_continues_hook, free_to_paid are probabilities 0-1 (free_to_paid = ad says free, page asks for payment).' },
        { role: 'user', content: `AD\nHeadline: ${ad.headline}\nBody: ${ad.body}\nOffer type: ${offerType}\n\nPAGE\nTitle: ${page.title}\nHeadlines: ${page.headlines.join(' | ')}\nText: ${page.text.slice(0, 3500)}` }] });
      same = data.same_offer; hook = data.headline_continues_hook; freeToPaid = data.free_to_paid; match = data.match; cost = c; tokensUsed = t;
    } catch (e) { return { ...fields, lp_status: 'analysis_error', error_detail: e.message }; }
  }
  const r2 = v => +Math.min(1, Math.max(0, v)).toFixed(2);
  same = r2(same);
  match ||= same >= 0.6 ? 'matches' : same >= 0.35 ? 'details_differ' : same >= 0.15 ? 'different_offer' : 'unrelated';
  return { ...fields, lp_match: match, lp_same_offer: same, lp_headline_continues_hook: r2(hook), lp_free_to_paid: r2(freeToPaid),
    mismatch: same <= 0.35 || freeToPaid > 0.6, _lp_cost: cost, _lp_tokens: tokensUsed };
}

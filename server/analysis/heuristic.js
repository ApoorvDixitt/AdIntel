// Offline, rule-based stand-in for the LLM judge. Same output shape; confidences are deliberately modest.
import { CATEGORICAL, STAGES, SCALES, TAGS } from '../taxonomy.js';

const has = (t, re) => re.test(t);
function pick(labels, text, rules, fallback) {
  const s = Object.fromEntries(labels.map(l => [l, 0.05]));
  for (const [label, re, w = 1] of rules) if (s[label] !== undefined && re.test(text)) s[label] += w;
  if (Object.values(s).every(v => v === 0.05) && s[fallback] !== undefined) s[fallback] += 0.6;
  const total = Object.values(s).reduce((a, b) => a + b, 0);
  const label = labels.reduce((a, b) => (s[b] > s[a] ? b : a));
  return { label, conf: +(s[label] / total).toFixed(2) };
}
const level = (x, n = 4) => { // spread probability over 0..n-1 around x
  const p = Array.from({ length: n }, (_, i) => Math.exp(-((i - x) ** 2) / 0.6));
  const t = p.reduce((a, b) => a + b, 0);
  return p.map(v => +(v / t).toFixed(2));
};

export function analyzeHeuristic(ad) {
  const t = [ad.headline, ad.body, ad.link_description, ad.cta_button].filter(Boolean).join(' \n ').toLowerCase();
  const out = { categorical: {}, scales: {}, tags: {} };
  const R = {
    hook_type: [['pain_problem', /tired of|struggl|problem|pain|stop |sick of|worry/], ['desire_outcome', /get the|achieve|dream|imagine|transform|goals?|results?/],
      ['curiosity', /\?|secret|discover|find out|why |how /], ['social_proof', /\d[\d,.]*\s?(\+|k|million)?\s?(customers|users|people|reviews)|rated|loved by|#1|best[- ]sell/],
      ['authority', /expert|official|doctor|certified|award|trusted/], ['offer_led', /% ?off|sale|discount|free|deal|save|offer|coupon/],
      ['news_launch', /new\b|launch|introducing|just dropped|now available|arrives|meet the/], ['contrarian', /stop doing|myth|wrong|no more|not what/],
      ['story', /when i|my story|years ago|once upon/], ['comparison', /\bvs\b|better than|compared|switch from|alternative/],
      ['urgency_scarcity', /last chance|ends (today|soon)|hurry|limited|only \d+|today only|while (stocks|supplies)/], ['identity_callout', /for (men|women|moms|dads|runners|founders|creators|teams|students)|attention/]],
    offer_type: [['discount', /% ?off|discount|sale|save|coupon|deal/], ['free_trial', /free trial|try (it )?free|\b\d+[- ]day trial/], ['free_lead_magnet', /free (guide|ebook|webinar|masterclass|workshop|checklist|template)/],
      ['free_consultation', /free (consult|demo|audit|quote|call)/], ['bundle_bonus', /bundle|bonus|buy \d get|combo/], ['guarantee', /guarantee|money[- ]back|refund/],
      ['delivery_perk', /free (shipping|delivery)|same[- ]day|express/], ['app_install', /install|download the app|get the app/]],
    cta_ask: [['buy_now', /shop|buy|order|purchase|add to cart/], ['register_event', /register|reserve your seat|save your spot|webinar|rsvp/], ['sign_up', /sign up|join|subscribe|get started|create account/],
      ['book_call', /book|schedule|appointment|call us/], ['download_install', /download|install/], ['claim_offer', /claim|get offer|redeem|get (the )?deal/],
      ['message_us', /message|whatsapp|chat|contact|dm /], ['learn_more', /learn more|discover|explore|see more/]],
    creative_format: [['offer_promo', /% ?off|sale|discount|deal/], ['product_announcement', /new\b|launch|introducing/], ['testimonial_ugc', /review|testimonial|"|“|customer/],
      ['educational_howto', /how to|tips|guide|learn|steps/], ['comparison', /\bvs\b|compare|better than/], ['problem_solution', /tired|problem|struggl|fix|solve/],
      ['demo_showcase', /demo|watch|see how|in action/], ['brand_story', /our story|since \d{4}|founded|mission/], ['meme_entertainment', /lol|meme|😂/], ['lifestyle_aspiration', /dream|lifestyle|adventure|goals?|move|play/]],
    driver: [['price_value', /% ?off|save|cheap|deal|value|affordable|price/], ['trust_quality', /quality|trusted|premium|guarantee|crafted|durable|gear/], ['convenience', /easy|fast|simple|quick|delivery|effortless/],
      ['status_identity', /exclusive|elite|iconic|identity|style|statement/], ['fear_risk', /risk|avoid|protect|don't miss|mistake|lose/], ['curiosity_novelty', /new\b|discover|secret|first|introducing/],
      ['community_belonging', /community|together|join us|team/], ['performance_results', /results?|performance|faster|stronger|win|goal|better/]],
    funnel: [['cold_awareness', /introducing|meet|discover|new\b/], ['consideration', /compare|reviews?|why |how |learn/], ['direct_conversion', /% ?off|sale|today only|shop now|buy|order/],
      ['retargeting_close', /still thinking|come back|left behind|your cart|gear|shop now/], ['retention_loyalty', /welcome back|members?|loyalty|rewards|refer/]],
  };
  const fallbacks = { hook_type: 'other', offer_type: ad.is_dynamic_template ? 'full_price' : 'no_offer_brand', cta_ask: 'learn_more',
    creative_format: ad.is_dynamic_template || /^(dpa|dco)$/.test(ad.format) ? 'catalog_generic' : 'other', driver: 'other', funnel: 'consideration' };
  for (const k of Object.keys(CATEGORICAL)) {
    out.categorical[k] = pick(CATEGORICAL[k], t, R[k] || [], fallbacks[k]);
    if (k === 'creative_format' && (ad.is_dynamic_template || /^(dpa|dco)$/.test(ad.format))) out.categorical[k] = { label: 'catalog_generic', conf: 0.85 };
  }
  const stage = has(t, /% ?off|sale|shop now|buy|order|today only/) ? 4 : has(t, /compare|vs|reviews?|why/) ? 2.5 : has(t, /get the|gear|new\b/) ? 3 : has(t, /problem|tired|struggl/) ? 1 : 0.5;
  out.awareness = level(stage, STAGES.length);
  const nums = /\d/.test(t), hasOffer = /% ?off|free|sale|discount|save/.test(t);
  out.scales.hook_specificity = level(nums ? 2 : t.length > 60 ? 1 : 0.5);
  out.scales.offer_strength = level(hasOffer ? 2.2 : 0.6);
  out.scales.durability = level(ad.days_running > 90 ? 3 : ad.days_running > 30 ? 2 : ad.days_running > 7 ? 1 : 0.3);
  out.claim_risk = +(/guarantee|cure|best|#1|100%|proven|clinically|lose \d+/.test(t) ? 0.6 : 0.08).toFixed(2);
  const tag = { uses_specific_numbers: nums, mentions_price: /[$€£₹]\s?\d|\d+\s?(usd|inr|rs)|price|% ?off/.test(t), has_testimonial: /review|testimonial|"|“|customer/.test(t),
    has_urgency: /today|hurry|last chance|limited|ends|now/.test(t), has_guarantee: /guarantee|money[- ]back|refund/.test(t), targets_specific_audience: /for (men|women|moms|dads|kids|runners|athletes|founders|students)|your /.test(t) };
  for (const k of TAGS) out.tags[k] = tag[k] ? 0.8 : 0.05;
  return { answers: out, tokens: 0, cost_usd: 0, requests: 0, creative_sent: false };
}

// Offline stand-in for Jev: keyword rules that return answers in exactly Jev's shape, so the whole pipeline
// runs without an API key. Quality is far below Jev; use it for demos and tests only.

const RULES = {
  hook_type: {
    pain_problem: /tired of|struggl|problem|pain|sick of|worried|stop wasting/, desire_outcome: /get the|achieve|dream|imagine|transform|goals?|results?|look (good|great)/,
    curiosity: /\?|secret|discover|find out|why |how /, social_proof: /\d[\d,.]*\s?(\+|k|million)?\s?(customers|users|people|reviews)|rated|loved by|#1|best[- ]sell/,
    authority: /expert|official|doctor|certified|award|trusted by/, offer_led: /% ?off|sale|discount|\bfree\b|deal|save|coupon/,
    news_launch: /\bnew\b|launch|introducing|just dropped|now available|meet the/, contrarian: /stop doing|myth|wrong|no more/,
    story: /when i |my story|years ago/, comparison: /\bvs\.?\b|better than|compared|switch from/,
    urgency_scarcity: /last[- ]minute|last chance|ends (today|soon)|hurry|limited|only \d+ left|today only/, identity_callout: /for (men|women|moms|dads|runners|founders|creators|students)/,
  },
  offer_type: {
    discount: /% ?off|discount|sale|save|coupon|deal/, free_trial: /free trial|try (it )?free|\d+[- ]day trial/,
    free_lead_magnet: /free (guide|ebook|webinar|masterclass|workshop|checklist|template)/, free_consultation: /free (consult|demo|audit|quote|call)/,
    bundle_bonus: /bundle|bonus|buy \d get|combo/, guarantee: /guarantee|money[- ]back|refund/,
    delivery_perk: /free (shipping|delivery)|fast,? free|same[- ]day|express delivery/, app_install: /install|get the app|download the app/,
  },
  cta_ask: {
    buy_now: /shop|buy|order|purchase|add to cart/, register_event: /register|reserve your seat|save your spot|webinar|rsvp/,
    sign_up: /sign up|join|subscribe|get started/, book_call: /book|schedule|appointment/, download_install: /download|install/,
    claim_offer: /claim|redeem|get offer/, message_us: /message|whatsapp|chat with/, learn_more: /learn more|see more|explore/,
  },
  creative_format: {
    offer_promo: /% ?off|sale|discount|deal|free delivery/, product_announcement: /\bnew\b|launch|introducing/, testimonial_ugc: /review|testimonial|“|customer/,
    educational_howto: /how to|tips|guide|steps/, comparison: /\bvs\.?\b|compare|better than/, problem_solution: /tired|problem|struggl|fix|solve/,
    demo_showcase: /demo|watch|see how|in action/, brand_story: /our story|since \d{4}|founded|mission/, meme_entertainment: /lol|meme|😂/,
    lifestyle_aspiration: /dream|lifestyle|adventure|play|game|field|court/,
  },
  driver: {
    price_value: /% ?off|save|cheap|deal|value|affordable/, trust_quality: /quality|trusted|premium|crafted|durable|gear/,
    convenience_time: /easy|fast|simple|quick|delivery|last[- ]minute/, status_identity: /exclusive|iconic|style|statement/,
    performance_results: /results?|performance|faster|stronger|\bwin\b/, fear_safety: /risk|avoid|protect|don.t miss|mistake/,
    novelty_excitement: /\bnew\b|discover|first|introducing/, belonging_community: /community|together|join us|team/,
  },
  funnel: {
    cold_prospecting: /introducing|meet|discover/, warm_consideration: /compare|reviews?|why |learn/,
    retargeting_close: /shop now|buy|order|gear|last[- ]minute/, retention_loyalty: /welcome back|members?|loyalty|rewards|refer/,
  },
};
const NOUL = {
  claim_risk: /guarantee|cure|\bbest\b|#1|100%|proven|clinically|lose \d+/,
  tag_uses_specific_numbers: /\d/, tag_mentions_price: /[$€£₹]\s?\d|\d+\s?(usd|inr|rs\.?)|% ?off/,
  tag_has_testimonial: /review|testimonial|“|customer says/, tag_has_urgency: /today|hurry|last chance|last[- ]minute|limited|ends/,
  tag_has_guarantee: /guarantee|money[- ]back|refund/, tag_targets_specific_audience: /for (men|women|moms|dads|kids|runners|athletes|founders|students)/,
  lp_same_offer: null, lp_headline_continues_hook: null, lp_free_to_paid: null,
};

const textOf = state => JSON.stringify(state).toLowerCase().replace(/\\n/g, ' ');
const round = v => Math.round(v * 100) / 100;
const normalise = obj => {
  const t = Object.values(obj).reduce((a, b) => a + b, 0) || 1;
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, round(v / t)]));
};
const concentration = probs => { // 1 - normalised entropy, the same idea as Jev's "how concentrated" confidence
  const p = Object.values(probs).filter(x => x > 0), n = Object.keys(probs).length;
  if (n < 2) return 1;
  return round(1 + p.reduce((s, x) => s + x * Math.log(x), 0) / Math.log(n));
};
const overlap = (a, b) => {
  const A = new Set(a.match(/[a-z0-9]{4,}/g) || []), B = new Set(b.match(/[a-z0-9]{4,}/g) || []);
  if (!A.size) return 0.5;
  let n = 0; for (const t of A) if (B.has(t)) n++;
  return n / A.size;
};

function answerChoice(key, q, text, state) {
  const rules = RULES[key] || {};
  const raw = Object.fromEntries(Object.keys(q.criteria).map(o => [o, 0.15 + (rules[o]?.test(text) ? 2 : 0)]));
  if (key === 'creative_format' && state?.ad?.is_catalog) raw.catalog_generic += 4;
  if (key === 'offer_type' && !Object.keys(RULES.offer_type).some(o => RULES.offer_type[o].test(text))) raw[state?.ad?.is_catalog ? 'full_price' : 'no_offer_brand'] += 1.5;
  if (key === 'lp_match') {
    const s = overlap(JSON.stringify(state.ad || '').toLowerCase(), JSON.stringify(state.page || '').toLowerCase());
    Object.assign(raw, { matches: s * 3, details_differ: 1 - Math.abs(s - 0.5), different_offer: (1 - s) * 1.2, unrelated: (1 - s) ** 2 });
  }
  const probabilities = normalise(raw);
  const top = Object.keys(probabilities).reduce((a, b) => (probabilities[b] > probabilities[a] ? b : a));
  return { type: 'choice', choice: top, probabilities, confidence: concentration(probabilities) };
}

function answerScore(key, q, text, state) {
  const n = q.criteria.length;
  const days = state?.ad?.days_running ?? 0;
  const target = {
    awareness: /% ?off|sale|shop now|buy|order|today only/.test(text) ? 3.6 : /compare|reviews?|why/.test(text) ? 2.2 : /problem|tired|struggl/.test(text) ? 1 : 3,
    hook_specificity: /\d/.test(text) ? 2.2 : text.length > 400 ? 1.2 : 0.6,
    offer_strength: /% ?off|\bfree\b|sale|discount|save/.test(text) ? 2.1 : 1,
    durability: days > 180 ? 2.8 : days > 30 ? 2 : days > 7 ? 1.2 : 0.6,
  }[key] ?? (n - 1) / 2;
  const raw = Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i), Math.exp(-((i - target) ** 2) / 0.5)]));
  const probabilities = normalise(raw);
  const position = round(Object.entries(probabilities).reduce((s, [i, p]) => s + i * p, 0));
  return { type: 'score', score: position, probabilities, legend: Object.fromEntries(q.criteria.map((c, i) => [String(i), c])), confidence: concentration(probabilities) };
}

function answerNoul(key, text, state) {
  if (key === 'lp_same_offer' || key === 'lp_headline_continues_hook') {
    const s = overlap(JSON.stringify(state.ad || '').toLowerCase(), JSON.stringify(state.page || '').toLowerCase());
    return { type: 'noul', noul: round(Math.min(0.95, 0.1 + s)) };
  }
  if (key === 'lp_free_to_paid') {
    const ad = JSON.stringify(state.ad || '').toLowerCase(), page = JSON.stringify(state.page || '').toLowerCase();
    return { type: 'noul', noul: /\bfree\b/.test(ad) && !/\bfree\b/.test(page) && /price|checkout|\$|₹|€|£/.test(page) ? 0.75 : 0.05 };
  }
  return { type: 'noul', noul: NOUL[key]?.test(text) ? 0.82 : 0.06 };
}

export async function decideOffline({ state, questions }) {
  const text = textOf(state);
  const answers = {};
  for (const [key, q] of Object.entries(questions)) {
    answers[key] = q.type === 'choice' ? answerChoice(key, q, text, state)
      : q.type === 'score' ? answerScore(key, q, text, state) : answerNoul(key, text, state);
  }
  return { answers, model: 'offline-rules', inputTokens: 0, cost: 0 };
}

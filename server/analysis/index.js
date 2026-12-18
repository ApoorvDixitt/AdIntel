import { config } from '../config.js';
import { CATEGORICAL, SCALES, TAGS, STAGES, JUDGMENTS_PER_AD, REVIEW_BELOW, REVIEW_KEYS } from '../taxonomy.js';
import { analyzeHeuristic } from './heuristic.js';
import { analyzeLlm } from './llm.js';
import { checkLandingPage } from './landing.js';

export const analyzerName = config.analyzer;
const r1 = v => Math.round(v * 10) / 10;
const expected = p => p.reduce((s, v, i) => s + i * v, 0);

/** Judge one ad and return its full row (the shape the UI, the CSV and the report read). */
export async function analyzeAd(ad) {
  const t0 = performance.now();
  const run = config.analyzer === 'openai' ? analyzeLlm : async a => analyzeHeuristic(a);
  const { answers, tokens, cost_usd, requests, creative_sent } = await run(ad);
  const row = {
    ad_id: ad.ad_id, brand: ad.brand, format: ad.format, days_running: ad.days_running, variant_count: ad.variant_count,
    button_label: ad.cta_button, first_line: String(ad.body || ad.headline || '').split('\n')[0].slice(0, 140),
    landing_url: ad.landing_url, creative_sent, preview_path: ad.preview_path, lp_status: 'pending',
  };
  for (const k of Object.keys(CATEGORICAL)) { row[k] = answers.categorical[k].label; row[k + '_conf'] = answers.categorical[k].conf; }
  const stageIdx = answers.awareness.indexOf(Math.max(...answers.awareness));
  Object.assign(row, { awareness_stage: STAGES[stageIdx], awareness_score: +expected(answers.awareness).toFixed(2), awareness_conf: Math.max(...answers.awareness) });
  for (const s of SCALES) Object.assign(row, { [s]: r1(expected(answers.scales[s])), [s + '_conf']: Math.max(...answers.scales[s]), [s + '_probs']: answers.scales[s] });
  row.claim_risk = answers.claim_risk;
  for (const t of TAGS) row['tag_' + t] = answers.tags[t];
  const confs = { ...Object.fromEntries(Object.keys(CATEGORICAL).map(k => [k, row[k + '_conf']])), awareness: row.awareness_conf,
    ...Object.fromEntries(SCALES.map(s => [s, row[s + '_conf']])) };
  row.needs_review = REVIEW_KEYS.filter(k => confs[k] < REVIEW_BELOW).map(k => (k === 'awareness' ? 'awareness' : k)).join(',') || null;
  Object.assign(row, { judgments: JUDGMENTS_PER_AD, cost_usd, tokens, requests, analysis_ms: Math.round(performance.now() - t0) });
  return row;
}

/** Fold the landing-page verdict into a row. Returns the cost of the page judgment. */
export async function addLandingPage(row, ad) {
  const lp = await checkLandingPage(ad, row.offer_type);
  const { _lp_cost = 0, _lp_tokens = 0, error_detail, ...fields } = lp;
  Object.assign(row, fields);
  row.cost_usd = +(row.cost_usd + _lp_cost).toFixed(9);
  row.tokens += _lp_tokens;
  if (_lp_cost) row.requests += 1;
  return { cost: _lp_cost, error: error_detail };
}

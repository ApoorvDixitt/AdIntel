// One Jev request per ad -> the row the UI, report and CSV read. Field names, order and rounding follow the live original.
import { config } from '../config.js';
import { safeFetch } from '../lib/net.js';
import { decide } from './jev.js';
import { TEARDOWN_QUESTIONS, CHOICE_KEYS, SCALE_KEYS, TAG_KEYS, STAGES, THRESHOLDS } from './questions.js';

const r2 = v => Math.round(v * 100) / 100;
export const isCatalog = ad => /^(dpa|dco)$/i.test(ad.format || '') || !!ad.is_dynamic_template || /\{\{.+\}\}/.test(ad.body || '');

const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return null; } };

/** What a person would look at to judge the ad: named fields, nothing irrelevant (TypeSafe "human test"). */
export function teardownState(ad) {
  const cardTitles = [...new Set((ad.cards || []).map(c => c.title).filter(Boolean))].slice(0, 6);
  return {
    ad: {
      advertiser: ad.brand,
      format: ad.format,
      is_catalog: isCatalog(ad),
      headline: ad.headline || null,
      body: ad.body || null,
      link_description: ad.link_description?.trim() || null,
      button: ad.cta_button || null,
      destination: hostOf(ad.landing_url),
      days_running: ad.days_running,
      ...(cardTitles.length > 1 ? { card_titles: cardTitles } : {}),
    },
  };
}

async function imagePart(ad) {
  const src = ad.image_urls?.[0] || ad.video_thumbnail_url || ad.cards?.[0]?.image;
  if (!src) return null;
  try {
    const r = await safeFetch(src, { timeoutMs: 8000, maxBytes: 4_000_000, headers: { accept: 'image/jpeg,image/png' } });
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (r.status !== 200 || !/^image\/(jpeg|png)$/.test(type)) return null; // Jev accepts PNG or JPEG data URLs
    return { type: 'image_url', image_url: { url: `data:${type};base64,${r.body.toString('base64')}` } };
  } catch { return null; }
}

/** Probabilities object {"0":p,...} or {option:p} -> array in criteria order. */
const probsArray = (answer, n) => Array.from({ length: n }, (_, i) => r2(answer.probabilities?.[String(i)] ?? 0));

export async function analyseAd(ad) {
  const t0 = performance.now();
  const stateObj = teardownState(ad);
  let state = stateObj, creativeSent = false;
  if (config.sendCreativeImage) {
    const img = await imagePart(ad);
    if (img) { state = [`ad: ${JSON.stringify(stateObj.ad)}`, 'Ad creative image:', img]; creativeSent = true; }
  }
  const { answers, inputTokens, cost } = await decide({ state, questions: TEARDOWN_QUESTIONS });

  const review = CHOICE_KEYS.filter(k => {
    const top = Math.max(...Object.values(answers[k].probabilities || { x: answers[k].confidence ?? 0 }));
    return top < THRESHOLDS.reviewTopProbability;
  });
  const row = {
    ...ad,
    first_line: String(ad.body || ad.headline || '').trim().split('\n')[0],
    button_label: ad.cta_button || null,
    creative_sent: creativeSent,
    needs_review: review.join(',') || null,
    judgments: Object.keys(TEARDOWN_QUESTIONS).length,
    cost_usd: cost,
    tokens: inputTokens,
    requests: 1,
    lp_status: 'pending',
  };
  for (const k of ['hook_type', 'offer_type', 'cta_ask']) { row[k] = answers[k].choice; row[k + '_conf'] = r2(answers[k].confidence); }
  const aw = answers.awareness;
  row.awareness_stage = STAGES[Math.min(STAGES.length - 1, Math.max(0, Math.round(aw.score)))];
  row.awareness_score = r2(aw.score);
  row.awareness_conf = r2(aw.confidence);
  for (const k of ['creative_format', 'driver', 'funnel']) { row[k] = answers[k].choice; row[k + '_conf'] = r2(answers[k].confidence); }
  for (const k of SCALE_KEYS) {
    const a = answers[k];
    row[k] = r2(a.score); row[k + '_conf'] = r2(a.confidence); row[k + '_probs'] = probsArray(a, TEARDOWN_QUESTIONS[k].criteria.length);
  }
  row.claim_risk = r2(answers.claim_risk.noul);
  for (const k of TAG_KEYS) row[k] = r2(answers[k].noul);
  row.analysis_ms = Math.round(performance.now() - t0);
  return row;
}

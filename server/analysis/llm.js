// LLM judge: one chat-completions request per ad answering all 17 judgments as structured JSON.
import { config } from '../config.js';
import { CATEGORICAL, STAGES, SCALES, TAGS } from '../taxonomy.js';
import { safeFetch } from '../net.js';

const probArray = n => ({ type: 'array', items: { type: 'number' }, minItems: n, maxItems: n });
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: [...Object.keys(CATEGORICAL), 'awareness_probs', ...SCALES.map(s => s + '_probs'), 'claim_risk', 'tags'],
  properties: {
    ...Object.fromEntries(Object.entries(CATEGORICAL).map(([k, labels]) => [k, {
      type: 'object', additionalProperties: false, required: ['label', 'confidence'],
      properties: { label: { type: 'string', enum: labels }, confidence: { type: 'number' } },
    }])),
    awareness_probs: probArray(STAGES.length),
    ...Object.fromEntries(SCALES.map(s => [s + '_probs', probArray(4)])),
    claim_risk: { type: 'number' },
    tags: { type: 'object', additionalProperties: false, required: TAGS, properties: Object.fromEntries(TAGS.map(t => [t, { type: 'number' }])) },
  },
};

const SYSTEM = `You are a paid-media strategist tearing down one Facebook/Instagram ad. Answer every question about the ad.
Categorical questions: choose exactly one label and give your confidence 0-1 that it is the right label.
awareness_probs: probability for each stage in order [${STAGES.join(', ')}] (sums to 1).
hook_specificity_probs: how concrete the opening is - [vague, somewhat specific, specific, very specific] (sums to 1).
offer_strength_probs: [no offer, weak, solid, compelling] (sums to 1).
durability_probs: how long this creative could keep working before fatigue - [days, weeks, months, evergreen] (sums to 1).
claim_risk: probability the ad makes a claim that needs substantiation or risks policy review.
tags: probability 0-1 for each of ${TAGS.join(', ')}.
Label meanings: hook_type = how the first line grabs attention; offer_type = what the viewer is promised for acting; cta_ask = the action requested;
creative_format = the ad's structure; driver = the main buying motivation; funnel = the buyer stage it targets.
Judge only from the supplied text and image. Output JSON matching the schema.`;

async function imageDataUrl(url) {
  try {
    const r = await safeFetch(url, { timeoutMs: 8000, maxBytes: 2_500_000, headers: { accept: 'image/*' } });
    const type = r.headers.get('content-type') || '';
    if (r.status !== 200 || !type.startsWith('image/')) return null;
    return `data:${type.split(';')[0]};base64,${r.body.toString('base64')}`;
  } catch { return null; }
}

const norm = (arr, n) => {
  const a = Array.from({ length: n }, (_, i) => Math.max(0, +arr?.[i] || 0));
  const t = a.reduce((x, y) => x + y, 0) || 1;
  return a.map(v => +(v / t).toFixed(2));
};
const clamp01 = v => +Math.min(1, Math.max(0, +v || 0)).toFixed(2);

export async function chatJson({ messages, schemaName, schema, signal }) {
  const res = await fetch(config.openaiBase + '/chat/completions', {
    method: 'POST', signal: signal || AbortSignal.timeout(60000),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + config.openaiKey },
    body: JSON.stringify({ model: config.openaiModel, temperature: 0, messages,
      response_format: { type: 'json_schema', json_schema: { name: schemaName, strict: true, schema } } }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`LLM request failed (HTTP ${res.status}): ${json.error?.message || 'no detail'}`);
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error('LLM returned no content');
  const u = json.usage || {};
  const cost = ((u.prompt_tokens || 0) * config.priceInPerM + (u.completion_tokens || 0) * config.priceOutPerM) / 1e6;
  return { data: JSON.parse(content), tokens: u.total_tokens || 0, cost };
}

export async function analyzeLlm(ad) {
  const text = [`Format: ${ad.format}`, `Advertiser: ${ad.brand}`, `Running: ${ad.days_running ?? 'unknown'} days`,
    `Headline: ${ad.headline || '(none)'}`, `Body: ${ad.body || '(none)'}`, `Link description: ${ad.link_description || '(none)'}`,
    `Button: ${ad.cta_button || '(none)'}`, `Destination: ${ad.landing_url || '(none)'}`].join('\n');
  const content = [{ type: 'text', text }];
  let creativeSent = false;
  const img = config.sendImage ? (ad.image_urls?.[0] || ad.video_thumbnail_url) : null;
  if (img) { const d = await imageDataUrl(img); if (d) { content.push({ type: 'image_url', image_url: { url: d, detail: 'low' } }); creativeSent = true; } }
  const { data, tokens, cost } = await chatJson({
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content }], schemaName: 'ad_teardown', schema: SCHEMA });
  const answers = { categorical: {}, scales: {}, tags: {} };
  for (const k of Object.keys(CATEGORICAL)) answers.categorical[k] = { label: data[k].label, conf: clamp01(data[k].confidence) };
  answers.awareness = norm(data.awareness_probs, STAGES.length);
  for (const s of SCALES) answers.scales[s] = norm(data[s + '_probs'], 4);
  answers.claim_risk = clamp01(data.claim_risk);
  for (const t of TAGS) answers.tags[t] = clamp01(data.tags[t]);
  return { answers, tokens, cost_usd: cost, requests: 1, creative_sent: creativeSent };
}

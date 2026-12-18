// Column order observed in the original export (it is the row's key order).
export const CSV_COLUMNS = ['ad_id', 'brand', 'format', 'days_running', 'variant_count', 'button_label', 'first_line', 'landing_url',
  'lp_homepage', 'creative_sent', 'img', 'lp_status', 'hook_type', 'hook_type_conf', 'offer_type', 'offer_type_conf', 'cta_ask',
  'cta_ask_conf', 'creative_format', 'creative_format_conf', 'driver', 'driver_conf', 'funnel', 'funnel_conf', 'awareness_stage',
  'awareness_score', 'awareness_conf', 'hook_specificity', 'hook_specificity_conf', 'hook_specificity_probs', 'offer_strength',
  'offer_strength_conf', 'offer_strength_probs', 'durability', 'durability_conf', 'durability_probs', 'claim_risk', 'tokens',
  'tag_uses_specific_numbers', 'tag_mentions_price', 'tag_has_testimonial', 'tag_has_urgency', 'tag_has_guarantee',
  'tag_targets_specific_audience', 'judgments', 'cost_usd', 'needs_review', 'lp_kind', 'lp_via', 'lp_title', 'lp_headlines',
  'requests', 'analysis_ms'];
// lp_match & friends are not in the original's CSV header; append them only when present so nothing observed is lost.
const EXTRA = ['lp_match', 'lp_same_offer', 'lp_headline_continues_hook', 'lp_free_to_paid', 'mismatch'];

const cell = v => {
  if (v == null) return '""';
  const s = Array.isArray(v) ? v.join(',') : String(v);
  return '"' + s.replace(/"/g, '""') + '"';
};

export function rowsToCsv(rows) {
  const cols = [...CSV_COLUMNS, ...EXTRA.filter(k => rows.some(r => r[k] != null))];
  return [cols.map(cell).join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n') + '\n';
}

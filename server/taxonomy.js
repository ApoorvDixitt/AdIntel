// Label vocabularies. hook_type, offer_type, cta_ask, creative_format and awareness_stage come straight from the
// original front end (NICE / FMT_COLORS / STAGES in app.js). driver and funnel are not enumerated anywhere in the client;
// only "trust_quality" and "retargeting_close" were observed, so the rest of those two lists is a design choice.
export const HOOK_TYPES = ['pain_problem', 'desire_outcome', 'curiosity', 'social_proof', 'authority', 'offer_led',
  'news_launch', 'contrarian', 'story', 'comparison', 'urgency_scarcity', 'identity_callout', 'other'];
export const OFFER_TYPES = ['discount', 'free_trial', 'free_lead_magnet', 'free_consultation', 'bundle_bonus', 'guarantee',
  'delivery_perk', 'app_install', 'full_price', 'no_offer_brand'];
export const CTA_ASKS = ['buy_now', 'register_event', 'sign_up', 'book_call', 'download_install', 'claim_offer',
  'message_us', 'learn_more'];
export const CREATIVE_FORMATS = ['problem_solution', 'offer_promo', 'product_announcement', 'lifestyle_aspiration',
  'catalog_generic', 'educational_howto', 'testimonial_ugc', 'demo_showcase', 'brand_story', 'comparison',
  'meme_entertainment', 'other'];
export const STAGES = ['unaware', 'problem_aware', 'solution_aware', 'product_aware', 'most_aware'];
export const DRIVERS = ['price_value', 'trust_quality', 'convenience', 'status_identity', 'fear_risk',
  'curiosity_novelty', 'community_belonging', 'performance_results', 'other'];
export const FUNNELS = ['cold_awareness', 'consideration', 'direct_conversion', 'retargeting_close', 'retention_loyalty'];
export const TAGS = ['uses_specific_numbers', 'mentions_price', 'has_testimonial', 'has_urgency', 'has_guarantee',
  'targets_specific_audience'];
export const LP_MATCH = ['matches', 'details_differ', 'different_offer', 'unrelated'];

export const CATEGORICAL = {
  hook_type: HOOK_TYPES, offer_type: OFFER_TYPES, cta_ask: CTA_ASKS, creative_format: CREATIVE_FORMATS,
  driver: DRIVERS, funnel: FUNNELS,
};
export const SCALES = ['hook_specificity', 'offer_strength', 'durability']; // four-level (0..3) distributions
// 6 tags + claim_risk + 5 categorical-ish + awareness + 3 scales + ... = 17 judgments per ad (matches the original).
export const JUDGMENTS_PER_AD = Object.keys(CATEGORICAL).length + 1 + SCALES.length + 1 + TAGS.length; // 6+1+3+1+6 = 17

// A judgment below this confidence is listed in `needs_review` (observed: 0.48 flagged, 0.50 not).
export const REVIEW_BELOW = 0.5;
export const REVIEW_KEYS = [...Object.keys(CATEGORICAL), 'awareness', ...SCALES];

export const LP_STATUS = {
  pending: 'checking page', ok: 'page read', no_url: 'no link', not_a_web_page: 'not a web page', blocked: 'page blocked',
  too_little_text: 'no readable text', error: "didn't load", catalog: 'catalog ad', analysis_error: 'analysis error',
  timeout: 'page too slow to load', stopped: 'stopped before the page loaded', interrupted: 'app closed before the page loaded',
};
export const TERMINAL_STATES = ['done', 'failed', 'interrupted', 'stopped'];

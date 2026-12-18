// Every Jev question AdIntel asks, in one place (the TypeSafe skill's advice: keep wording, options and thresholds together).
//
// Shape and count are observed on the original: 17 judgments per ad in one request
// (6 Choice + awareness Score over 5 stages + 3 four-level Scores + claim-risk Noul + 6 tag Nouls).
// Option names for hook/offer/cta/format/stage are the exact labels the original front end knows.
// driver/funnel options: only trust_quality, convenience_time and retargeting_close were observed; the rest are ours.
// Instructions and criteria text is our reconstruction; the original's wording is server-side and not observable.

export const STAGES = ['unaware', 'problem_aware', 'solution_aware', 'product_aware', 'most_aware'];

const choice = (instructions, criteria) => ({ type: 'choice', instructions, criteria });
const score = (instructions, criteria) => ({ type: 'score', instructions, criteria });
const noul = (instructions, yes, no) => ({ type: 'noul', instructions, criteria: { true: yes, false: no } });

export const TEARDOWN_QUESTIONS = {
  hook_type: choice('How does the opening line of `ad.body` (or `ad.headline` when there is no body) grab attention?', {
    pain_problem: 'It names a problem, frustration or pain the viewer has.',
    desire_outcome: 'It promises an outcome or state the viewer wants.',
    curiosity: 'It withholds something or poses a question so the viewer wants to know more.',
    social_proof: 'It leads with how many people use, buy or rate the product.',
    authority: 'It leads with an expert, credential, award or official endorsement.',
    offer_led: 'It leads with a discount, deal, free item or price.',
    news_launch: 'It announces something new, a launch, a drop or an update.',
    contrarian: 'It challenges a common belief or tells the viewer to stop doing something.',
    story: 'It opens a personal or customer story.',
    comparison: 'It compares the product with an alternative or a before/after.',
    urgency_scarcity: 'It leads with a deadline, limited stock or a last chance.',
    identity_callout: 'It calls out a specific audience, such as "for new moms" or "founders".',
    other: 'The opening is generic brand copy, a bare product name, or a template placeholder.',
  }),
  offer_type: choice('What does the ad promise the viewer for acting?', {
    discount: 'A price reduction, sale, coupon or percentage off.',
    free_trial: 'Free use of the product for a limited period.',
    free_lead_magnet: 'A free webinar, guide, masterclass, template or checklist.',
    free_consultation: 'A free call, demo, audit or quote.',
    bundle_bonus: 'An extra item, bundle or bonus with the purchase.',
    guarantee: 'A money-back or satisfaction guarantee as the main promise.',
    delivery_perk: 'Free, fast or same-day delivery or shipping.',
    app_install: 'Installing an app.',
    full_price: 'The product at its normal price, with no incentive.',
    no_offer_brand: 'No product or offer at all, only brand messaging.',
  }),
  cta_ask: choice('What action does the ad ask the viewer to take, judging from `ad.button` and the copy?', {
    buy_now: 'Buy, shop or order a product.',
    register_event: 'Register for or attend an event, webinar or class.',
    sign_up: 'Create an account, join or subscribe.',
    book_call: 'Book a call, appointment or demo.',
    download_install: 'Download or install an app or file.',
    claim_offer: 'Claim, redeem or unlock a specific offer.',
    message_us: 'Send a message on WhatsApp, Messenger or chat.',
    learn_more: 'Read more or visit a page, with no stronger ask.',
  }),
  creative_format: choice('Which structure does this ad creative follow?', {
    problem_solution: 'It sets up a problem and presents the product as the fix.',
    offer_promo: 'It is built around a sale, deal or promotion.',
    product_announcement: 'It introduces a new product, feature or collection.',
    lifestyle_aspiration: 'It shows the life or identity the product belongs to.',
    catalog_generic: 'It is a product-feed or catalog ad: product name, image and price with generic copy.',
    educational_howto: 'It teaches something: tips, steps or how-to content.',
    testimonial_ugc: 'A customer or creator speaks about their experience.',
    demo_showcase: 'It shows the product being used or what it does.',
    brand_story: 'It tells the story, mission or values of the company.',
    comparison: 'It compares with competitors, alternatives or before/after.',
    meme_entertainment: 'It is a joke, meme or entertainment piece.',
    other: 'None of these structures describes the ad.',
  }),
  driver: choice('Which buying motivation does the ad mainly appeal to?', {
    price_value: 'Saving money or getting more for the money.',
    trust_quality: 'Quality, craftsmanship, reliability or a trusted brand.',
    convenience_time: 'Ease, speed, saving time or effort.',
    status_identity: 'Style, status or expressing who the viewer is.',
    performance_results: 'Measurable results, performance or getting better at something.',
    fear_safety: 'Avoiding a loss, risk, mistake or danger.',
    novelty_excitement: 'Something new, exciting or fun to try.',
    belonging_community: 'Belonging to a group, community or movement.',
  }),
  funnel: choice('Which kind of audience is this ad written for?', {
    cold_prospecting: 'People who have never heard of the brand.',
    warm_consideration: 'People comparing options who need reasons to choose this one.',
    retargeting_close: 'People who already know the product and need a final push to buy.',
    retention_loyalty: 'Existing customers: repeat purchase, upgrade, referral or loyalty.',
  }),
  awareness: score('How aware of the product does the ad assume the viewer already is?', [
    'The ad assumes the viewer does not yet know they have the problem.',
    'The ad assumes the viewer feels the problem but knows no solution.',
    'The ad assumes the viewer knows solutions exist but not this product.',
    'The ad assumes the viewer knows this product and is weighing it.',
    'The ad assumes the viewer is ready to buy and only needs the deal or a reminder.',
  ]),
  hook_specificity: score('How concrete is the opening line of the ad?', [
    'The opening is vague or generic and could be about any product.',
    'The opening names the product or category but makes no concrete claim.',
    'The opening makes a concrete claim, a named benefit or a specific situation.',
    'The opening uses exact numbers, names or details the viewer can check.',
  ]),
  offer_strength: score('How compelling is the reason to act now?', [
    'There is no reason given to act.',
    'The product is available, with no incentive to act now.',
    'There is a clear incentive such as a discount, perk or free item.',
    'There is a strong incentive with a deadline, guarantee or unusually good terms.',
  ]),
  durability: score('How long could this creative keep running before it goes stale?', [
    'Days: it is tied to a specific date or flash event.',
    'Weeks: it is tied to a season, sale or campaign.',
    'Months: it is product-focused and changes only when the product does.',
    'Evergreen: the message stays true for years.',
  ]),
  claim_risk: noul('Does the ad make a claim that would need proof, such as a health, income, "best" or guaranteed-result claim?',
    'The ad states a result, superlative or guarantee that a reviewer would ask the advertiser to substantiate.',
    'The ad describes the product, price or offer without results that need proof.'),
  tag_uses_specific_numbers: noul('Does the ad copy contain specific numbers, such as amounts, counts, percentages or durations?',
    'A specific number appears in the copy.', 'The copy contains no specific numbers.'),
  tag_mentions_price: noul('Does the ad state a price, a discount amount or a cost?',
    'A price, discount amount or cost is stated.', 'No price or discount amount is stated.'),
  tag_has_testimonial: noul('Does the ad quote or present a customer, user or creator speaking about the product?',
    'A customer, user or creator is quoted or presented speaking.', 'The brand speaks in its own voice only.'),
  tag_has_urgency: noul('Does the ad tell the viewer to act by a deadline or because supply is limited?',
    'A deadline, countdown, limited stock or last chance is stated.', 'The ad sets no time or supply limit.'),
  tag_has_guarantee: noul('Does the ad offer a guarantee, refund or risk-free promise?',
    'A guarantee, refund or risk-free promise is stated.', 'No guarantee or refund is mentioned.'),
  tag_targets_specific_audience: noul('Does the ad name a specific group of people it is for?',
    'The ad names a group, such as runners, parents, founders or a city.', 'The ad addresses everyone.'),
};

// Second request, only when a landing page was read (the original shows "two requests" for those ads).
export const LANDING_QUESTIONS = {
  lp_match: choice('How well does `page` keep the promise made in `ad`?', {
    matches: 'The page presents the same product and offer the ad promised.',
    details_differ: 'Same product and offer, but price, terms or details differ from the ad.',
    different_offer: 'The page shows the brand but a different product or offer than the ad.',
    unrelated: 'The page has nothing to do with the ad.',
  }),
  lp_same_offer: noul('Does `page` show the same offer that `ad` promises?',
    'The offer in the ad is visible on the page.', 'The offer from the ad cannot be found on the page.'),
  lp_headline_continues_hook: noul('Does the main headline of `page` continue the opening line of `ad`?',
    'The page headline repeats or directly follows on from the ad\'s opening.', 'The page headline is about something else.'),
  lp_free_to_paid: noul('Does `ad` promise something free while `page` asks for payment to get it?',
    'The ad says free and the page asks for money for that same thing.', 'Either nothing free was promised or the page keeps it free.'),
};

export const CHOICE_KEYS = Object.keys(TEARDOWN_QUESTIONS).filter(k => TEARDOWN_QUESTIONS[k].type === 'choice');
export const SCALE_KEYS = ['hook_specificity', 'offer_strength', 'durability'];
export const TAG_KEYS = Object.keys(TEARDOWN_QUESTIONS).filter(k => k.startsWith('tag_'));
export const optionsOf = key => Object.keys(TEARDOWN_QUESTIONS[key].criteria);

// Thresholds (code owns the decisions; Jev only supplies judgments).
export const THRESHOLDS = {
  // A Choice goes to "Needs review" when its top option has less than this probability. Observed: only Choice judgments
  // are ever listed, and the flag is not monotonic in the stored confidence (0.52 flagged, 0.50 not), so the original
  // uses a value it does not store; the top-option probability is our assumption.
  reviewTopProbability: 0.6,
  // Noul cut-offs recommended by the TypeSafe skill.
  yes: 0.7,
  no: 0.3,
};

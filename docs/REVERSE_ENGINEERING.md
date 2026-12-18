# Reverse-engineering report

Target: `https://outskill-adintel.vaibhavsisinty.chatgpt.site/`, examined 2026-12-18.
Tools: REA 6.8.0 (`analyze_web_bundle`, `capture_web_screenshot`, `capture_browser_scenario`, `compare_web_screenshots`,
`compare_web_captures`) with headless Brave, plus direct HTTP probes of every asset and API route and three live searches
(1 ad each). Raw captures are in [`evidence/original-site/`](evidence/original-site/); REA results are in [`evidence/rea/`](evidence/rea/).

Each finding is marked **Observed** (seen in a response), **Inferred** (follows from observations, not seen directly) or
**Unknown**. The original's server code is not exposed: no source maps, no OpenAPI document, and probes of `robots.txt`,
`/api`, `/docs` and similar paths all return `404 {}`. The backend was therefore rebuilt from its behaviour.

## 1. Platform

- **Observed:** the site is served from `*.chatgpt.site` behind Cloudflare, and application errors carry `x-sites-error-origin: application`.
- **Inferred:** it is a [ChatGPT Site](https://learn.chatgpt.com/docs/sites), an app that Codex builds and OpenAI hosts. Sites provide a
  D1 (SQLite) database and R2 object storage, and do not support background services. That explains the step-driven design in section 3.

## 2. Frontend

- **Observed:** plain static files with no framework, bundler or source maps: `app.js` (1,278 lines), `report.js`, `scan.js`,
  `signal.js`, three stylesheets, Fira Sans fonts and a hero image. REA's static route inventory is empty because there is
  no router; every endpoint was read from `app.js`.
- **Observed:** all report numbers (shares, "most repeated copy", landing-page coverage) are computed in the browser.
- AdIntel ships these files unchanged except for branding: the title, the header wordmark, the favicon, one report sentence
  and the CSV file name. The Cloudflare bot-check script injected at the edge is not part of the app and was dropped.

## 3. How a run executes

- **Observed:** `POST /api/runs` returns `{id}` immediately. A run left unpolled for 25 seconds was still `scraping` with 0 ads
  and `elapsed: 0`.
- **Observed:** each `POST /api/runs/:id/step` does work inside the request. In one run the first step took 2.8 s and
  returned 1 ad (`analysing`), and the second took 29.4 s and returned `done`. `GET /api/runs/:id` never advances a run.
- **Observed:** runs are tied to an `ad_session` cookie (UUID, HttpOnly, 1-year lifetime). Without it a run returns 404.
- **Observed:** `stats` keys: `status, analysed, pulled, scraped, errors, judgments, elapsed, mismatches, pages_read, analysis_cost`.
- **Rebuilt as:** `server/runs/engine.js`, a resumable state machine in SQLite that runs only inside `step`, within a time budget.

## 4. The decision model: Jev

The author described "a decision model called JEV". The data is consistent with that, and identifies the price tier:

- **Observed:** every reported analysis cost equals input tokens × $0.042 per million, exactly:
  2,686 tokens → $0.000112812; 2,697 → $0.000113274; 5,471 → $0.0002298; 5,460 → $0.0002293.
- [Jev](https://openrouter.ai/docs/guides/community/jev) is TypeSafe's decision model. It bills input tokens only, with free
  output, and OpenRouter lists `typesafe/jev-1.14` at $0.042 per million (`typesafe/jev-1.16` is now $0.021).
  Several other decision models share the $0.042 price, so the cost alone does not single out Jev. The author's statement
  together with the cost does. **Inferred:** the original runs Jev 1.13 or 1.14, and the rebuild defaults to `typesafe/jev-1.14`.
- Decision models return typed answers instead of text:
  **Choice** (option, probabilities, confidence), **Score** (probability-weighted position, per-level probabilities,
  confidence) and **Noul** (probability of yes).
- **Observed:** the row fields have exactly those shapes. Six labels each carry a `_conf`. Three scores have a 0-3 position
  plus four probabilities; for example durability `[0, 0.01, 0.05, 0.94]` gives 2.9, the probability-weighted position.
  Awareness is a position over five stages: 3.08 maps to stage 3, `product_aware`. Claim risk and six tags are single probabilities.
- **Observed:** 17 judgments per ad in one request (`judgments: 17`, `requests: 1`): 6 Choice, 4 Score and 7 Noul.
- **Observed:** the live site sends text only (`creative_sent: false`, about 2,700 tokens). The older replay data sent the image
  (`creative_sent: true`, about 5,470 tokens).
- **Observed:** `needs_review` only ever lists Choice judgments, and does not follow the stored confidence (0.52 flagged,
  0.50 not flagged; awareness at 0.24 not flagged). **Inferred:** it uses a value the row does not store. The rebuild flags a
  Choice whose top option is below 0.6.
- **Unknown:** the exact wording of the 17 questions. The rebuild's wording is in `server/decisions/questions.js`,
  written to the rules in TypeSafe's skill. Option names for hook, offer, CTA, format and stage are the original's.
  `driver` and `funnel` are partly reconstructed (observed: `trust_quality`, `convenience_time`, `retargeting_close`).

## 5. "Skills in the background"

- **Inferred:** these are agent skills (`SKILL.md` instruction files) that Codex loads while it builds a ChatGPT Site.
  TypeSafe publishes an [official Jev skill](https://github.com/typesafe-ai/skills/blob/main/skills/typesafe-ai/SKILL.md)
  for this purpose, and the original's design follows its advice: Jev makes judgments and code makes decisions, many
  questions share one request, and the state uses named fields.
- They shaped how the app was built; they do not run in production. AdIntel includes that skill unchanged (MIT) and adds
  one for this codebase in `.agents/skills/`.
- **Unknown:** which other skills were used. Candidates include a ChatGPT Sites skill and a ScrapeCreators skill.

## 6. Ad data: ScrapeCreators

- **Inferred** (not observable from outside): the ad fields (`variant_count` from a collation count, `cta_button`, `page_avatar`,
  `dpa`/`dco` formats) match ScrapeCreators' Meta Ad Library API, and OpenRouter publishes a
  [Jev + ScrapeCreators cookbook](https://openrouter.ai/docs/guides/community/jev). The rebuild calls
  `search/companies`, then pages `company/ads` with the cursor.

## 7. Landing pages

- **Observed:** statuses `ok, no_url, not_a_web_page, blocked, too_little_text, error, catalog, analysis_error, timeout`.
  Catalog (`dpa`/`dco`) ads are not fetched. A doubleclick tracking link produced `error`.
- **Observed:** `lp_homepage` is true only for a bare root (`nike.com/` is true, `nike.com/us/en_us` is false).
- **Observed in the client:** a second request (`requests: 2`) yields `lp_match`, `lp_same_offer`, `lp_headline_continues_hook`
  and `lp_free_to_paid`. The client's `lp_via: "browser"` string suggests the older version used a real browser.
  **Rebuilt as:** an HTTP fetch, then four Jev questions; `mismatch` is decided in code.

## 8. Corrections to the first rebuild

The first version was rebuilt before Jev was identified. Fixed in this version:

| Before | Now |
|---|---|
| OpenAI chat model writing JSON confidences | Jev decision model (OpenRouter or TypeSafe), with probabilities from the model |
| Background worker; steps only read state | Work happens only inside `step`, as observed |
| Runs keyed by `adintel_client` cookie, JSON files | `ad_session` cookie (as observed), SQLite (D1-compatible) |
| Rows in the old replay shape | Rows in the live shape: ad fields first, same key order |
| `needs_review` included scores and awareness | Choice judgments only, as observed |
| `lp_homepage` true for locale paths | Only a bare root, as observed |
| Fixed CSV column list | Row keys in order plus `lp_via`, as in the live export |
| Image always sent to the model | Text only by default, as on the live site |

## 9. REA verification

From [`evidence/rea/verification.json`](evidence/rea/verification.json):

| Check | Result |
|---|---|
| Home page, original vs rebuild before rebranding | identical: 0 of 921,600 pixels changed |
| Replay demo, original vs rebuild before rebranding | identical: 0 of 921,600 pixels changed |
| Replay scenario: requests and DOM | same same-origin requests; DOM differs only by Cloudflare's injected script |
| Home and replay after rebranding | 1,304 pixels (0.14%) changed, all inside the header wordmark ([before/after](evidence/rea/header-before-after.png)) |
| Search scenario on the rebuild (type, submit, teardown, report) | all steps completed, previews served, no page errors |

## 10. What is not verified

- Real calls to Jev and ScrapeCreators: no keys were available. `test/providers.test.js` checks both clients against local
  mocks of each vendor's documented request and response format.
- How well the reconstructed question wording agrees with the original's judgments on the same ads.

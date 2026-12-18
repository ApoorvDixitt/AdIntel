# Reverse-engineering report: AdIntel by Outskill

Target: `https://outskill-adintel.vaibhavsisinty.chatgpt.site/` (captured 2026-12-18).
Method: REA browser tooling (`analyze_web_bundle`, `capture_web_screenshot`, `capture_browser_scenario` against the rebuild) plus direct HTTP
capture of every asset, endpoint and one live search. Evidence below is labelled **Observed**, **Inferred** or **Unknown**.
Raw captures are in `reverse-engineering/original-capture/`.

## What the product is

A single-page tool. The user enters advertisers (name, Facebook page ID, page link or Ad Library link), a country, and ads-per-advertiser.
The backend pulls their live Meta (Facebook/Instagram) ads, asks an LLM 17 questions about each ad (hook, offer, CTA, format, motivation, funnel stage,
awareness stage, three 0-3 quality scores, claim risk, six message tags), optionally reads each ad's landing page and judges whether it keeps the ad's promise,
and streams the results into a "sorting" animation, a strategy report, and a filterable creative library.

## Frontend (Observed, shipped verbatim)

| File | Role |
|---|---|
| `/` | Static HTML shell (the Cloudflare bot-challenge script injected at the edge was removed) |
| `/static/app.js` (1278 lines) | All app logic: chips input, recent searches, run polling, cyclone sort animation, teardown panel, library, CSV link |
| `/static/report.js` | `renderCreativeReport()`: strategy report computed client-side from the rows |
| `/static/scan.js`, `/static/signal.js` | Canvas animations (particle sphere while collecting, hero signal) |
| `/static/style.css`, `studio.css`, `outskill.css` | Styling |
| `/brand/*` | Fira Sans woff2 (400/500/600), hero.webp, icon.avif, `/static/outskill.svg` logo |

No bundler, no framework, no source maps. REA's static route inventory returned empty (plain scripts), so endpoints were read directly from `app.js`.
All report numbers (percentages, "most repeated copy", "X of Y comparable landing pages differed") are computed in the browser, not the server.

## Backend contract (Observed)

See [API.md](API.md). Notable behaviours:

* The client **polls** `POST /api/runs/:id/step` every 1.4 s; no SSE or WebSocket. A live `step` sequence was recorded: `scraping` (t≈4 s) → `analysing` (1 ad) → `done` (t≈18 s, 17 judgments).
* Runs are per-browser. The same id returned `{}` 404 without the session cookie and worked with it.
* `GET /api/runs` was empty for a fresh browser; `nike-replay` is a hard-coded finished run with bundled thumbnails.
* Rows for live runs carry `preview_path` = `/api/runs/:id/preview/:adId`, a same-origin image proxy (Meta CDN URLs are signed and expire).
* `needs_review` lists judgments whose confidence is under 0.5 (0.48 flagged, 0.50 not, across the two replay rows).
* Score fields are the expected value of a 4-bin distribution on a 0-3 scale (`Σ i·p`, rounded to one decimal): hook_specificity 0.22 for `[0.78,0.22,0,0]`, durability 2.9 for `[0,0.01,0.05,0.94]`.
* Judgments per ad = 6 categorical + awareness + 3 scores + claim risk + 6 tags = **17**, in **1 request** (2 when a landing page is also judged).
* Cost of one ad ≈ US$0.0001 (2,686 tokens) → a very small, cheap model. The UI quotes `estimated_usd_per_ad = 0.00035`.

## Server-side facts that could **not** be observed

| Question | Status | What the rebuild does |
|---|---|---|
| Which service supplies Meta Ad Library data | **Inferred**: field names (`collation_count`, `publisher_platform`, `snapshot.cta_text`, `page_profile_picture_url`), the `collection_cost_est` stat and the pay-per-ad estimate match a paid Ad Library scraping API | `ScrapeCreators` collector (`/v1/facebook/adLibrary/*`), offline fixture collector as fallback |
| Which LLM and prompt | **Unknown.** 4-bin probability arrays suggest token log-probabilities, not self-reported probabilities | OpenAI-compatible chat-completions, structured JSON, default `gpt-4.1-nano`; rule-based heuristic fallback |
| `driver` and `funnel` vocabularies | **Unknown** (only `trust_quality`, `retargeting_close` seen) | Design choice in `server/taxonomy.js` |
| Landing-page reader | **Inferred** from stats `pages_read`, `browser_cost_est`, `lp_via: "browser"` string in the client | Plain HTTP fetch + HTML text extraction (no headless browser) |
| Persistence, dedupe rules, rate limits, auth | **Unknown** | JSON files under `data/store/`, dedupe by ad id, 3 concurrent runs |
| `Replay` thumbnails/sort timing | **Observed** (client-side) | Unchanged |

## Behaviour check of the rebuild

`npm test` (8 tests): brand-input parsing, CSV byte-format against the original export, ad normalisation, 17-judgment contract and taxonomy,
landing-page helpers, SSRF guard, full HTTP lifecycle (create → poll → done → CSV → reuse cache → per-browser isolation → clear), failure notice.
A real-browser scenario (REA `capture_browser_scenario`, Brave) typed "Nike", submitted, and waited for the teardown panel to render: all steps completed.
Not verified: live ScrapeCreators and OpenAI calls (no keys available), landing-page judgments against live sites, visual parity screenshots.

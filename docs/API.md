# HTTP API

All routes were observed on the original unless marked *(rebuild)*. JSON responses send `cache-control: no-store`;
every response sends `referrer-policy: no-referrer` and `x-content-type-options: nosniff`. Unknown routes return `404 {}`.

Runs belong to one browser. The server sets `ad_session=<uuid>; Path=/; Max-Age=31536000; HttpOnly` on the first call,
and a run requested without that cookie returns 404.

| Method & path | Behaviour |
|---|---|
| `GET /api/config` | `{search_available, estimated_usd_per_ad, terminal_states, lp_labels}` |
| `GET /api/runs` | This browser's runs as `{id, created, request, stats}`, newest first; `[]` when none. `nike-replay` is not listed. |
| `POST /api/runs` | Body `{brands, country, per_brand, reuse}` -> `{id}`. Invalid input -> 400 with a plain-text message the page shows. Does no work. |
| `GET /api/runs/:id` | `{meta, ads, rows, state, terminal, live}`. Reads stored state; never advances the run. |
| `POST /api/runs/:id/step` | Advances the run for up to `STEP_BUDGET_MS`, then returns the same body as `GET`. `nike-replay` -> 404. |
| `POST /api/runs/:id/stop` | Marks the run to stop; the next step ends it as `stopped`. |
| `DELETE /api/runs/:id` | Hides a finished run from Recent (kept, restorable). 409 while running. |
| `DELETE /api/runs` | Hides every finished run; running ones stay. |
| `GET /api/runs/:id/csv` | `text/csv`, `attachment; filename="adintel.csv"`. Every cell quoted, arrays joined with `,`. Header: row keys in order, then `lp_via`. |
| `GET /api/runs/:id/preview/:adId` | Same-origin copy of the ad image, `cache-control: private, max-age=86400`. *(rebuild: Meta CDN hosts only)* |
| `GET /runs/nike-replay/img/:adId.jpg` | Bundled replay thumbnails. |

## Request

```json
{ "brands": ["Nike", "15087023444", "https://www.facebook.com/ads/library/?view_all_page_id=15087023444"],
  "country": "IN | US | GB | AE | SG | AU | CA | ALL", "per_brand": 0, "reuse": true }
```

`per_brand: 0` means unlimited (capped at `MAX_ADS_PER_BRAND`). `reuse` serves an identical advertiser search from the last 6 hours.

## States

`scraping` -> `analysing` -> `done`, or `failed`, `stopped`, `interrupted`. A run nobody polls for 15 minutes becomes `interrupted` *(rebuild)*.

`stats` (key order as observed): `status, analysed, pulled, scraped, errors, judgments, elapsed, mismatches, pages_read, analysis_cost`,
plus `notice` when there is something to tell the user. `elapsed` is whole seconds since creation.

## Ad

`ad_id, brand, page_id, page_avatar, format (image|video|carousel|dpa|dco|…), body, headline, link_description, cta_button,
landing_url, image_urls[], video_thumbnail_url, video_url, variant_count, days_running, card_count, ad_library_url, is_active, preview_path`

## Row (one per ad)

The ad's fields, then:

| Field | Source |
|---|---|
| `first_line, button_label, creative_sent` | code |
| `needs_review` | code: comma list of Choice judgments whose top option is below 0.6 |
| `judgments, cost_usd, tokens, requests` | 17 (+4 with a landing page); Jev `usage.cost`; Jev input tokens; 1 or 2 |
| `lp_status` | code; values and labels in `/api/config` |
| `hook_type, offer_type, cta_ask, creative_format, driver, funnel` + `_conf` | Jev Choice: `choice`, `confidence` |
| `awareness_stage, awareness_score, awareness_conf` | Jev Score over 5 stages; stage = rounded position |
| `hook_specificity, offer_strength, durability` + `_conf`, `_probs` | Jev Score over 4 levels: position (0-3), confidence, level probabilities |
| `claim_risk, tag_*` (6) | Jev Noul: probability of yes |
| `analysis_ms` | code |
| `lp_homepage, lp_kind, lp_via, lp_title, lp_headlines` | landing-page reader |
| `lp_match, lp_same_offer, lp_headline_continues_hook, lp_free_to_paid` | second Jev request |
| `mismatch` | code: not a homepage, and same-offer < 0.3, free-to-paid > 0.7, or match = unrelated |

A row that failed analysis is `{ad_id, brand, error}`.

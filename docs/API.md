# HTTP API

Every route below was observed on the original site except where marked *(design)*. All JSON responses send `cache-control: no-store`.
Runs are scoped to the browser: the original used a sticky per-browser identity (a run created without the cookie jar returned 404 on the next call);
this rebuild uses an `adintel_client` cookie.

| Method & path | Behaviour |
|---|---|
| `GET /api/config` | `{search_available, estimated_usd_per_ad, terminal_states, lp_labels}` |
| `GET /api/runs` | This browser's runs (`meta` objects), newest first. `[]` when none. The bundled `nike-replay` is not listed. |
| `POST /api/runs` | Body `{brands: string[], country, per_brand, reuse}` → `{id}`. 400 plain-text message when invalid. |
| `GET /api/runs/:id` | `{meta, ads, rows, state, terminal, live}`. `nike-replay` is a built-in finished run. Unknown id → 404 `{}`. |
| `POST /api/runs/:id/step` | Poll tick. Same body as `GET`, cumulative `ads` / `rows`. The client calls it every 1.4 s while `live`. |
| `POST /api/runs/:id/stop` | Stops a running search → state `stopped`. |
| `DELETE /api/runs/:id` | Moves a finished run to `.cleared/` (restorable). 409 if still running. |
| `DELETE /api/runs` | Clears every finished run, keeps running ones. |
| `GET /api/runs/:id/csv` | `text/csv`, `attachment; filename="outskill-adintel.csv"`, every cell quoted, arrays joined with `,`. |
| `GET /api/runs/:id/preview/:adId` | Same-origin image proxy for an ad creative, `cache-control: private, max-age=86400`. *(rebuild restricts hosts to Meta CDNs and blocks private IPs)* |
| `GET /runs/nike-replay/img/:adId.jpg` | Bundled thumbnails for the replay demo. |

## Request

```json
{ "brands": ["Nike", "15087023444", "https://www.facebook.com/ads/library/?view_all_page_id=15087023444"],
  "country": "IN|US|GB|AE|SG|AU|CA|ALL", "per_brand": 0, "reuse": true }
```
`per_brand` 0 means unlimited (the rebuild caps it at `MAX_ADS_PER_BRAND`). `reuse` serves a previous identical search from a cache for 6 hours.

## Run states

`scraping` → `analysing` → `done`, or `failed` / `stopped` / `interrupted` (server restarted mid-run). Terminal: done, failed, interrupted, stopped.

`meta.stats` keys: `status, notice, scraped, pulled, pages_read, analysed, judgments, mismatches, errors, dropped, duplicates,
browser_cost_est, elapsed, analysis_cost, analysis_ms_total, collection_cost_est`.

## Ad object (collector output)

`ad_id, brand, page_id, page_avatar, format (dpa|image|video|carousel…), body, headline, link_description, cta_button, landing_url, caption,
start_date (epoch s), days_running, variant_count, platforms[], card_count, is_dynamic_template, cards[{title,body,image,cta}], image_urls[],
video_url, video_thumbnail_url, ad_library_url, is_active, preview_path`

## Row object (analysis output, one per ad)

Identity: `ad_id, brand, format, days_running, variant_count, button_label, first_line, landing_url, creative_sent, preview_path`.
Judgments (17 per ad, one LLM request): `hook_type, offer_type, cta_ask, creative_format, driver, funnel` (each with `_conf`), `awareness_stage` + `awareness_score` + `awareness_conf`,
`hook_specificity, offer_strength, durability` (0-3 score + `_conf` + 4-bin `_probs`), `claim_risk`, six `tag_*` probabilities.
Bookkeeping: `needs_review` (comma list of judgments with confidence < 0.5), `judgments, cost_usd, tokens, requests, analysis_ms`.
Landing page: `lp_status, lp_homepage, lp_kind, lp_via, lp_title, lp_headlines, lp_match, lp_same_offer, lp_headline_continues_hook, lp_free_to_paid, mismatch`.
A row that failed analysis is `{ad_id, brand, error}`.

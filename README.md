# AdIntel

Search any advertiser in the Meta Ad Library, pull their live Facebook and Instagram ads, and get a teardown of each one:
hook, offer, call to action, creative format, buying motivation, funnel and awareness stage, three quality scores,
claim risk, message tags and a landing-page check. It then builds a strategy report, a filterable creative library and a CSV.

AdIntel is a working rebuild of an app published on ChatGPT Sites. The frontend is the original's, unchanged except for branding.
The backend is rebuilt from the original's observed behaviour and runs on the same services the original's own data
points to: **ScrapeCreators** for ads and **Jev**, TypeSafe's decision model, for every judgment.
How this was established: [docs/REVERSE_ENGINEERING.md](docs/REVERSE_ENGINEERING.md).

## Quick start

```bash
node -v        # 22.13 or newer (uses the built-in node:sqlite)
npm start      # http://127.0.0.1:8080
npm test
```

With no keys it runs offline: "Replay Nike search" works, and searching **Nike** analyses two bundled ads with a
rule-based stand-in for Jev. To search any advertiser, copy `.env.example` to `.env` and add two keys:

| Key | Get it at | Used for |
|---|---|---|
| `SCRAPECREATORS_API_KEY` | https://app.scrapecreators.com | Live ads from the Meta Ad Library |
| `OPENROUTER_API_KEY` (or `TYPESAFE_API_KEY`) | https://openrouter.ai/settings/keys | Jev judgments (`typesafe/jev-1.14`) |

Cost per ad is about $0.0001 for Jev (input tokens only: $0.042 per million on `jev-1.14`, $0.021 on `jev-1.16`) plus ScrapeCreators credits.

## How a search works

1. `POST /api/runs` stores the search and returns its id. Nothing runs yet.
2. The page polls `POST /api/runs/:id/step` every 1.4 s. Each step does up to `STEP_BUDGET_MS` of work and returns
   everything collected so far. A run nobody polls does not move, exactly like the original (built for a serverless host).
3. Collecting: each advertiser is resolved to a Facebook page (`search/companies`), then its active ads are paged in (`company/ads`).
4. Analysing: one Jev request per ad asks 17 typed questions (6 Choice, 4 Score, 7 Noul). If the ad links to a readable
   web page, a second request judges whether the page keeps the ad's promise.
5. Code, not the model, turns the answers into decisions: the review flag, the landing-page mismatch, the awareness stage.

## Layout

```
public/                     frontend (static HTML/JS/CSS, unchanged apart from branding)
server/
  index.js                  entry point
  app.js                    HTTP routes, ad_session cookie, static files, CSV, image proxy
  config.js                 environment configuration, validated at startup
  db.js                     SQLite schema (node:sqlite; ports to Cloudflare D1 unchanged)
  runs/engine.js            step-driven run state machine
  runs/store.js             runs, ads, rows and the 6-hour reuse cache
  collectors/               scrapecreators.js (live) and fixture.js (offline)
  decisions/questions.js    every Jev question, option and threshold, in one place
  decisions/jev.js          Jev client: OpenRouter Decisions API or TypeSafe System One API
  decisions/offline.js      keyless stand-in that answers in Jev's format
  decisions/teardown.js     ad -> Jev state -> row
  decisions/landing.js      landing-page reader and second Jev request
  lib/                      SSRF-safe fetch, brand input parsing, CSV, labels
data/nike-replay.json       the original's built-in demo run
.agents/skills/             agent skills: TypeSafe's official Jev skill, and one for this codebase
docs/                       API reference, reverse-engineering report, captured evidence
test/                       node:test suites (no network, no keys)
```

## Changing what AdIntel judges

Edit `server/decisions/questions.js`. Option names are part of the frontend contract (`public/static/app.js` maps them to
display names), so add new ones there too. Read `.agents/skills/typesafe-ai/SKILL.md` first; it explains how to word
questions for Jev. Coding agents (Codex, Claude Code, Kiro) pick both skills up from `.agents/skills/`.

## Notes

- The frontend files are the original author's work. Check that you may redistribute them before making this repository public.
- Landing pages are read with a plain HTTP fetch. Sites that need JavaScript to render show as "no readable text".
- Outbound fetches (landing pages, images) only go to public addresses. The image proxy only serves Meta CDN hosts.

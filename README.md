# AdIntel

Reverse-engineered rebuild of **AdIntel by Outskill** (`outskill-adintel.vaibhavsisinty.chatgpt.site`): search Meta Ad Library advertisers,
pull their live Facebook and Instagram ads, and get an AI teardown of each (hook, offer, CTA, format, motivation, funnel and awareness stage,
quality scores, claim risk, landing-page match), a strategy report, a filterable creative library and a CSV export.

* **Frontend:** the original static client, captured byte-for-byte from the live site (`public/`).
* **Backend:** a new zero-dependency Node.js server (`server/`) implementing the API the client expects.
* **Findings:** [docs/REVERSE_ENGINEERING.md](docs/REVERSE_ENGINEERING.md) (observed vs inferred vs unknown), [docs/API.md](docs/API.md).

## Run it

```bash
node -v            # 20.12 or newer
npm start          # http://127.0.0.1:8080
npm test
```

With no configuration it runs **offline**: the "Replay Nike search" button works, and searching "Nike" uses the two bundled sample ads with a rule-based analyser.

For real searches copy `.env.example` to `.env` and set:

| Variable | Purpose |
|---|---|
| `SCRAPECREATORS_API_KEY` | Pulls live ads from the Meta Ad Library (any advertiser, any country) |
| `OPENAI_API_KEY` | LLM analysis of each ad and landing page (`OPENAI_MODEL`, default `gpt-4.1-nano`; any OpenAI-compatible `OPENAI_BASE_URL` works) |

## Layout

```
public/                 original frontend (HTML, JS, CSS, fonts, replay images)
server/index.js         HTTP server and routes (/api/*, static, CSV, image proxy)
server/pipeline.js      run lifecycle: collect -> analyse -> landing page -> persist
server/collectors/      scrapecreators.js (live), fixture.js (offline)
server/analysis/        llm.js (OpenAI), heuristic.js (offline), landing.js (page reader/judge)
server/taxonomy.js      label vocabularies
server/store.js         per-browser JSON storage, 6-hour reuse cache
data/nike-replay.json   the original's built-in demo run
reverse-engineering/    raw captures of the original (HTML, headers, live poll responses)
test/                   node:test suite
```

## Notes

* The frontend files are Outskill's. They are included to make the rebuild behave identically; confirm you may redistribute them before making this repository public.
* `driver` and `funnel` label sets, the LLM prompt, the data vendor and the landing-page reader are inferred, not observed. See the report.
* Landing-page and image fetches go through an SSRF guard (public addresses only, redirects re-checked).

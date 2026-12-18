---
name: adintel
description: >
  Work on the AdIntel codebase: change the Jev questions that score each ad, add an ad source, or debug a search run.
  Use when editing server/decisions/*, server/collectors/*, server/runs/*, or when a teardown label looks wrong.
---

# Working on AdIntel

AdIntel pulls an advertiser's live Meta ads (ScrapeCreators) and asks Jev 17 typed questions about each one.
Read the `typesafe-ai` skill in this folder before changing any question.

## Where things live

- `server/decisions/questions.js`: every question, option, criterion and threshold. Change wording only here.
- `server/decisions/teardown.js`: builds the Jev `state` for an ad and maps answers onto row fields.
- `server/decisions/landing.js`: reads the landing page, asks the second request, decides `mismatch` in code.
- `server/runs/engine.js`: step-driven run state machine. Work happens only inside `POST /api/runs/:id/step`.
- `public/`: the frontend. It reads the row field names; renaming an option or field breaks it.

## Rules

1. Option names are part of the UI contract. `public/static/app.js` (`NICE`, `FMT_COLORS`, `STAGES`) maps
   hook, offer, CTA, format and stage labels to display names. Add an option there too, or it shows the raw key.
2. Keep 17 teardown questions unless you also update `judgments` expectations in the tests.
3. Jev judges, code decides. Thresholds live in `THRESHOLDS`; never ask Jev "is this a mismatch?".
4. A failed Jev call must surface as a row `error` or `lp_status: analysis_error`, never as a default answer.
5. Run `npm test` after every change. To check wording against the live model, ask the user first: it spends their
   OpenRouter or TypeSafe credit.

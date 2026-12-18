// The real Jev and ScrapeCreators clients, run against local mocks that follow each vendor's documented request
// and response shapes (OpenRouter Decisions API, ScrapeCreators Ad Library endpoints). No keys or network needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const seen = { decisions: [], scrape: [] };
const listen = handler => new Promise(r => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => r(s)); });
const body = req => new Promise(r => { let b = ''; req.on('data', c => (b += c)); req.on('end', () => r(b)); });

const decisions = await listen(async (req, res) => {
  const reqBody = JSON.parse(await body(req));
  seen.decisions.push({ auth: req.headers.authorization, body: reqBody });
  const answers = {};
  for (const [k, q] of Object.entries(reqBody.questions)) {
    if (q.type === 'noul') answers[k] = { type: 'noul', noul: 0.12 };
    if (q.type === 'choice') {
      const opts = Object.keys(q.criteria), probabilities = Object.fromEntries(opts.map((o, i) => [o, i === 1 ? 0.7 : 0.3 / (opts.length - 1)]));
      answers[k] = { type: 'choice', choice: opts[1], probabilities, confidence: 0.55 };
    }
    if (q.type === 'score') {
      const probabilities = Object.fromEntries(q.criteria.map((_, i) => [String(i), i === 2 ? 0.8 : 0.2 / (q.criteria.length - 1)]));
      answers[k] = { type: 'score', score: 2.05, probabilities, legend: {}, confidence: 0.77 };
    }
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ id: 'gen-dec-1', model: 'typesafe/jev-1.14-20261201', provider: 'TypeSafe', answers,
    usage: { input_tokens: 2686, output_tokens: 70, cost: 0.000112812 } }));
});

const scrape = await listen((req, res) => {
  const url = new URL(req.url, 'http://x');
  seen.scrape.push({ key: req.headers['x-api-key'], path: url.pathname, params: Object.fromEntries(url.searchParams) });
  res.writeHead(200, { 'content-type': 'application/json' });
  if (url.pathname === '/v1/facebook/adLibrary/search/companies')
    return res.end(JSON.stringify({ success: true, searchResults: [{ page_id: '99', name: 'Acme Shoes', page_alias: 'acmeshoes', likes: 10 }] }));
  const page = url.searchParams.get('cursor') ? 2 : 1;
  res.end(JSON.stringify({ success: true, cursor: page === 1 ? 'NEXT' : null, results: [{
    ad_archive_id: `ad${page}`, page_id: '99', page_name: 'Acme Shoes', is_active: true, start_date: Math.floor(Date.now() / 1000) - 86400 * 12,
    collation_count: 1, publisher_platform: ['FACEBOOK'],
    snapshot: { display_format: 'IMAGE', body: { text: `Run faster. 20% off this week only (${page})` }, title: 'Acme Racer', cta_text: 'Shop now',
      link_url: 'https://wa.me/123', images: [{ original_image_url: 'https://scontent.fbcdn.net/a.jpg' }], cards: [], videos: [] },
  }] }));
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adintel-prov-'));
Object.assign(process.env, {
  ADINTEL_SKIP_DOTENV: '1', DATABASE_FILE: path.join(tmp, 'db.sqlite'), STEP_BUDGET_MS: '0',
  COLLECTOR: 'scrapecreators', SCRAPECREATORS_API_KEY: 'test-scrape-key', SCRAPECREATORS_BASE_URL: `http://127.0.0.1:${scrape.address().port}`,
  DECISIONS_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'test-or-key', DECISIONS_URL: `http://127.0.0.1:${decisions.address().port}/api/v1/decisions`,
});
const { createServer } = await import('../server/app.js');

test('a search runs through ScrapeCreators and Jev with the documented wire formats', async t => {
  const app = createServer();
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  t.after(() => { app.close(); decisions.close(); scrape.close(); });
  const base = `http://127.0.0.1:${app.address().port}`;
  let cookie = '';
  const call = async (p, init = {}) => {
    const r = await fetch(base + p, { ...init, headers: { cookie } });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return r;
  };
  const { id } = await (await call('/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['Acme Shoes'], country: 'IN', per_brand: 0, reuse: false }) })).json();
  let snap;
  for (let i = 0; i < 30 && !snap?.terminal; i++) snap = await (await call(`/api/runs/${id}/step`, { method: 'POST' })).json();

  assert.equal(snap.state, 'done', snap.meta.stats.notice);
  assert.equal(snap.ads.length, 2, 'followed the pagination cursor');
  assert.deepEqual(seen.scrape.map(s => s.path), ['/v1/facebook/adLibrary/search/companies', '/v1/facebook/adLibrary/company/ads', '/v1/facebook/adLibrary/company/ads']);
  assert.ok(seen.scrape.every(s => s.key === 'test-scrape-key'));
  assert.deepEqual(seen.scrape[1].params, { pageId: '99', country: 'IN', status: 'ACTIVE' });
  assert.equal(seen.scrape[2].params.cursor, 'NEXT');

  assert.equal(seen.decisions.length, 2, 'one Jev request per ad (WhatsApp destination: no landing page request)');
  const sent = seen.decisions[0];
  assert.equal(sent.auth, 'Bearer test-or-key');
  assert.equal(sent.body.model, 'typesafe/jev-1.14');
  assert.equal(Object.keys(sent.body.questions).length, 17);
  for (const q of Object.values(sent.body.questions)) {
    assert.ok(q.instructions.length > 10);
    if (q.type === 'choice') assert.ok(Object.keys(q.criteria).length >= 2);
    if (q.type === 'score') assert.ok(Array.isArray(q.criteria));
    if (q.type === 'noul') assert.deepEqual(Object.keys(q.criteria), ['true', 'false']);
  }
  assert.equal(sent.body.state.ad.advertiser, 'Acme Shoes');

  const row = snap.rows[0];
  assert.equal(row.cost_usd, 0.000112812); assert.equal(row.tokens, 2686); assert.equal(row.requests, 1);
  assert.equal(row.hook_type, 'desire_outcome'); assert.equal(row.hook_type_conf, 0.55);
  assert.equal(row.awareness_score, 2.05); assert.equal(row.awareness_stage, 'solution_aware');
  assert.deepEqual(row.durability_probs, [0.07, 0.07, 0.8, 0.07]);
  assert.equal(row.claim_risk, 0.12);
  assert.equal(row.lp_status, 'not_a_web_page'); assert.equal(row.lp_kind, 'whatsapp');
  assert.equal(row.needs_review, null, 'top option at 0.7 is above the review threshold');
  assert.equal(snap.meta.stats.analysis_cost, 0.000225624);
  assert.equal(snap.meta.stats.judgments, 34);
});

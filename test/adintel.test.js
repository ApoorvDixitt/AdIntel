import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adintel-test-'));
Object.assign(process.env, {
  ADINTEL_SKIP_DOTENV: '1', DATABASE_FILE: path.join(tmp, 'test.sqlite'), COLLECTOR: 'fixture', DECISIONS_PROVIDER: 'offline',
  SCRAPECREATORS_API_KEY: '', OPENROUTER_API_KEY: '', TYPESAFE_API_KEY: '', STEP_BUDGET_MS: '0',
});

const { parseBrandInput } = await import('../server/lib/brand-input.js');
const { rowsToCsv } = await import('../server/lib/csv.js');
const { assertPublicUrl } = await import('../server/lib/net.js');
const { normalizeAd } = await import('../server/collectors/scrapecreators.js');
const { analyseAd, teardownState } = await import('../server/decisions/teardown.js');
const { destinationKind, extractPage, isHomepage } = await import('../server/decisions/landing.js');
const Q = await import('../server/decisions/questions.js');
const { createServer } = await import('../server/app.js');

const replay = JSON.parse(fs.readFileSync(new URL('../data/nike-replay.json', import.meta.url)));
const liveRow = JSON.parse(fs.readFileSync(new URL('../docs/evidence/original-site/live-adidas-step-2.json', import.meta.url))).rows[0];

test('question bank: 17 judgments with the original labels', () => {
  assert.equal(Object.keys(Q.TEARDOWN_QUESTIONS).length, 17);
  const types = Object.values(Q.TEARDOWN_QUESTIONS).map(q => q.type);
  assert.deepEqual([types.filter(t => t === 'choice').length, types.filter(t => t === 'score').length, types.filter(t => t === 'noul').length], [6, 4, 7]);
  for (const [k, v] of Object.entries({ hook_type: 'urgency_scarcity', offer_type: 'delivery_perk', creative_format: 'catalog_generic',
    driver: 'convenience_time', funnel: 'retargeting_close', cta_ask: 'buy_now' })) assert.ok(Q.optionsOf(k).includes(v), `${k} has ${v}`);
  assert.equal(Q.TEARDOWN_QUESTIONS.awareness.criteria.length, Q.STAGES.length);
  for (const s of Q.SCALE_KEYS) assert.equal(Q.TEARDOWN_QUESTIONS[s].criteria.length, 4);
});

test('analysed row has the live original\'s keys in the same order', async () => {
  const ad = normalizeLikeLive(replay.ads[0]);
  const row = await analyseAd(ad);
  assert.deepEqual(Object.keys(row), Object.keys(liveRow));
  assert.equal(row.judgments, 17);
  assert.equal(row.creative_format, 'catalog_generic');
  for (const s of Q.SCALE_KEYS) { assert.equal(row[s + '_probs'].length, 4); assert.ok(row[s] >= 0 && row[s] <= 3); }
  assert.ok(Q.STAGES.includes(row.awareness_stage));
  assert.ok(row.needs_review === null || row.needs_review.split(',').every(k => Q.CHOICE_KEYS.includes(k)), 'only Choice judgments are flagged');
});

test('teardown state carries named fields only', () => {
  const s = teardownState(normalizeLikeLive(replay.ads[0]));
  assert.equal(s.ad.advertiser, 'Nike'); assert.equal(s.ad.destination, 'nike.com'); assert.equal(s.ad.is_catalog, true);
  assert.ok(!JSON.stringify(s).includes('fbcdn'), 'no CDN URLs in the state');
});

test('normalizeAd maps an Ad Library record to the live ad shape', () => {
  const ad = normalizeAd({ ad_archive_id: '1', page_id: '2', page_name: 'Acme', start_date: 1700000000, collation_count: 3, is_active: true,
    snapshot: { display_format: 'IMAGE', body: { text: 'Hi' }, title: 'T', cta_text: 'Shop now', link_url: 'https://a.test',
      images: [{ original_image_url: 'https://x.fbcdn.net/a.jpg' }], cards: [] } }, 1700000000_000 + 86400_000 * 10);
  assert.deepEqual(Object.keys(ad), Object.keys(liveRow).slice(0, Object.keys(liveRow).indexOf('preview_path')));
  assert.equal(ad.days_running, 10); assert.equal(ad.variant_count, 3); assert.equal(ad.format, 'image'); assert.equal(ad.cta_button, 'Shop now');
});

test('brand input forms', () => {
  assert.equal(parseBrandInput('15087023444').pageId, '15087023444');
  assert.equal(parseBrandInput('https://www.facebook.com/ads/library/?view_all_page_id=123456&country=US').pageId, '123456');
  assert.equal(parseBrandInput('https://www.facebook.com/ads/library/?id=999888777').adId, '999888777');
  assert.equal(parseBrandInput('facebook.com/nike').exactAlias, 'nike');
  assert.throws(() => parseBrandInput('https://example.com/x'));
});

test('CSV matches the original export format', () => {
  const [header, first] = rowsToCsv(replay.rows).split('\n');
  assert.equal(header, Object.keys(replay.rows[0]).map(k => `"${k}"`).join(',')); // replay export header, as captured
  const liveHeader = fs.readFileSync(new URL('../docs/evidence/original-site/live-adidas-export-header.csv', import.meta.url), 'utf8').trim();
  assert.equal(rowsToCsv([liveRow]).split('\n')[0], liveHeader); // live export: row keys + trailing lp_via
  assert.match(first, /^"1693542465752505","Nike","dpa","9","","Shop now"/);
  assert.ok(first.includes('"0.35,0.57,0.08,0"'));
});

test('landing helpers', () => {
  assert.equal(destinationKind('https://wa.me/123'), 'whatsapp');
  assert.equal(destinationKind('https://example.com'), null);
  assert.equal(isHomepage('https://www.nike.com/'), true);
  assert.equal(isHomepage('https://www.nike.com/us/en_us'), false); // as observed in the original's replay rows
  const p = extractPage('<head><title>Hi &amp; bye</title></head><script>x()</script><h1>Big deal</h1><p>text</p>');
  assert.equal(p.title, 'Hi & bye'); assert.deepEqual(p.headlines, ['Big deal']); assert.ok(!p.text.includes('x()'));
});

test('SSRF guard rejects private and non-http targets', async () => {
  await assert.rejects(assertPublicUrl('http://127.0.0.1:8080/'));
  await assert.rejects(assertPublicUrl('http://169.254.169.254/latest/meta-data'));
  await assert.rejects(assertPublicUrl('file:///etc/passwd'));
});

test('HTTP API end to end', async t => {
  const server = createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = () => {
    let cookie = '';
    return async (p, init = {}) => {
      const r = await fetch(base + p, { ...init, headers: { ...(init.headers || {}), cookie } });
      const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      return r;
    };
  };
  const call = browser();
  const poll = async (c, id) => {
    for (let i = 0; i < 60; i++) { const s = await (await c(`/api/runs/${id}/step`, { method: 'POST' })).json(); if (s.terminal) return s; }
    throw new Error('run did not finish');
  };

  const cfgRes = await call('/api/config');
  assert.match(cfgRes.headers.get('set-cookie'), /^ad_session=[0-9a-f-]{36}; Path=\/; Max-Age=31536000; HttpOnly/);
  const cfg = await cfgRes.json();
  assert.deepEqual(cfg.terminal_states, ['done', 'failed', 'interrupted', 'stopped']);
  assert.equal(cfg.lp_labels.catalog, 'catalog ad');

  const rp = await (await call('/api/runs/nike-replay')).json();
  assert.equal(rp.rows.length, 2); assert.equal(rp.live, false);
  assert.equal((await call('/api/runs/nike-replay/step', { method: 'POST' })).status, 404); // as on the original
  assert.equal((await call('/runs/nike-replay/img/1693542465752505.jpg')).status, 200);
  assert.equal((await call('/%2e%2e/package.json')).status, 404);
  assert.equal((await call('/api/runs', { method: 'POST', body: '{"brands":[]}' })).status, 400);
  assert.equal(await (await call('/api/runs', { method: 'POST', body: '{"brands":["Nike"],"country":"XX"}' })).text(), 'unsupported country: XX');
  assert.deepEqual(await (await call('/api/runs')).json(), []);

  const { id } = await (await call('/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['Nike'], country: 'US', per_brand: 1, reuse: true }) })).json();
  // Step-driven: without polling nothing happens.
  const idle = await (await call(`/api/runs/${id}`)).json();
  assert.equal(idle.state, 'scraping'); assert.equal(idle.ads.length, 0);
  assert.deepEqual(Object.keys(idle.meta), ['id', 'created', 'request', 'stats']);

  const done = await poll(call, id);
  assert.equal(done.state, 'done'); assert.equal(done.ads.length, 1); assert.equal(done.rows.length, 1);
  assert.equal(done.meta.stats.judgments, 17); assert.equal(done.meta.stats.analysed, 1);
  assert.equal(done.rows[0].lp_status, 'catalog');
  assert.equal(done.ads[0].preview_path, `/api/runs/${id}/preview/${done.ads[0].ad_id}`);
  const csv = await call(`/api/runs/${id}/csv`);
  assert.equal(csv.headers.get('content-disposition'), 'attachment; filename="adintel.csv"');

  // Runs are private to the browser that made them.
  assert.equal((await browser()(`/api/runs/${id}`)).status, 404);

  // "Reuse recent results": a repeat search is served from the cache without new judgments.
  const again = (await (await call('/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['nike'], country: 'US', per_brand: 1, reuse: true }) })).json()).id;
  const reused = await poll(call, again);
  assert.equal(reused.rows[0].ad_id, done.rows[0].ad_id); assert.equal(reused.rows[0].hook_type, done.rows[0].hook_type);

  // Stop.
  const s = (await (await call('/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['Nike'], country: 'US', per_brand: 2, reuse: false }) })).json()).id;
  assert.equal((await call(`/api/runs/${s}`, { method: 'DELETE' })).status, 409); // still running
  await call(`/api/runs/${s}/stop`, { method: 'POST' });
  assert.equal((await poll(call, s)).state, 'stopped');

  // Unknown advertiser fails with a readable notice.
  const f = (await (await call('/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['Zzyzx Nonexistent'], country: 'US' }) })).json()).id;
  const failed = await poll(call, f);
  assert.equal(failed.state, 'failed'); assert.match(failed.meta.stats.notice, /Offline demo mode/);

  // Remove one, then clear the rest.
  assert.equal((await call(`/api/runs/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(`/api/runs/${id}`)).status, 404);
  assert.equal((await (await call('/api/runs')).json()).length, 3);
  await call('/api/runs', { method: 'DELETE' });
  assert.deepEqual(await (await call('/api/runs')).json(), []);
});

// The fixture keeps the original replay's ads; trim them to the live ad keys the way the collector does.
function normalizeLikeLive(a) {
  const keys = Object.keys(liveRow).slice(0, Object.keys(liveRow).indexOf('preview_path'));
  return { ...Object.fromEntries(keys.map(k => [k, a[k] ?? null])), preview_path: '/api/runs/x/preview/' + a.ad_id };
}

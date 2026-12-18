import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'adintel-test-'));
process.env.COLLECTOR = 'fixture';
process.env.ANALYZER = 'heuristic';
process.env.SCRAPECREATORS_API_KEY = '';
process.env.OPENAI_API_KEY = '';

const { parseBrandInput } = await import('../server/brand-input.js');
const { rowsToCsv, CSV_COLUMNS } = await import('../server/csv.js');
const { normalizeAd } = await import('../server/collectors/scrapecreators.js');
const { analyzeAd } = await import('../server/analysis/index.js');
const { destinationKind, extractPage, isHomepage } = await import('../server/analysis/landing.js');
const { assertPublicUrl } = await import('../server/net.js');
const { server } = await import('../server/index.js');
const T = await import('../server/taxonomy.js');

const replay = JSON.parse(fs.readFileSync(new URL('../data/nike-replay.json', import.meta.url)));

test('brand input forms', () => {
  assert.deepEqual(parseBrandInput('15087023444'), { kind: 'page_id', pageId: '15087023444', label: '15087023444' });
  assert.equal(parseBrandInput('https://www.facebook.com/ads/library/?view_all_page_id=123456&country=US').pageId, '123456');
  assert.equal(parseBrandInput('https://www.facebook.com/ads/library/?id=999888777').adId, '999888777');
  assert.equal(parseBrandInput('facebook.com/nike').exactAlias, 'nike');
  assert.equal(parseBrandInput('Nike').kind, 'name');
  assert.throws(() => parseBrandInput('https://example.com/x'));
  assert.throws(() => parseBrandInput('   '));
});

test('CSV matches the original header and quoting', () => {
  const csv = rowsToCsv(replay.rows);
  const [header, first] = csv.split('\n');
  assert.equal(header, CSV_COLUMNS.map(c => `"${c}"`).join(','));
  assert.match(first, /^"1693542465752505","Nike","dpa","9","","Shop now","Ball’s in your court\./);
  assert.ok(first.includes('"0.35,0.57,0.08,0"'), 'prob arrays are comma-joined');
});

test('normalizeAd maps an Ad Library record to the UI ad shape', () => {
  const ad = normalizeAd({ ad_archive_id: '1', page_id: '2', page_name: 'Acme', start_date: 1700000000, collation_count: 3, publisher_platform: ['FACEBOOK'], is_active: true,
    snapshot: { display_format: 'IMAGE', body: { text: 'Hi' }, title: 'T', cta_text: 'Shop now', link_url: 'https://a.test', images: [{ original_image_url: 'https://x.fbcdn.net/a.jpg' }], cards: [] } }, 1700000000_000 + 86400_000 * 10);
  assert.equal(ad.ad_id, '1'); assert.equal(ad.brand, 'Acme'); assert.equal(ad.days_running, 10); assert.equal(ad.variant_count, 3);
  assert.equal(ad.format, 'image'); assert.deepEqual(ad.image_urls, ['https://x.fbcdn.net/a.jpg']); assert.equal(ad.cta_button, 'Shop now');
});

test('analysis row obeys the taxonomy and the 17-judgment contract', async () => {
  for (const ad of replay.ads) {
    const row = await analyzeAd(ad);
    assert.equal(row.judgments, 17);
    assert.ok(T.HOOK_TYPES.includes(row.hook_type)); assert.ok(T.OFFER_TYPES.includes(row.offer_type));
    assert.ok(T.CTA_ASKS.includes(row.cta_ask)); assert.ok(T.CREATIVE_FORMATS.includes(row.creative_format));
    assert.ok(T.STAGES.includes(row.awareness_stage));
    for (const s of T.SCALES) { assert.equal(row[s + '_probs'].length, 4); assert.ok(row[s] >= 0 && row[s] <= 3); }
    for (const t of T.TAGS) assert.ok(row['tag_' + t] >= 0 && row['tag_' + t] <= 1);
    assert.equal(row.creative_format, 'catalog_generic'); // dpa ads are catalog creatives, as in the original data
  }
});

test('landing helpers', () => {
  assert.equal(destinationKind('https://wa.me/123'), 'whatsapp');
  assert.equal(destinationKind('https://play.google.com/store/apps/details?id=x'), 'app_store');
  assert.equal(destinationKind('https://example.com'), null);
  assert.equal(isHomepage('https://www.nike.com/'), true);
  assert.equal(isHomepage('https://www.nike.com/us/en_us'), true);
  assert.equal(isHomepage('https://www.nike.com/w/mens-shoes'), false);
  const p = extractPage('<title>Hi &amp; bye</title><script>x</script><h1>Big deal</h1><p>text</p>');
  assert.equal(p.title, 'Hi & bye'); assert.deepEqual(p.headlines, ['Big deal']); assert.ok(!p.text.includes('x</'));
});

test('SSRF guard rejects private and non-http targets', async () => {
  await assert.rejects(assertPublicUrl('http://127.0.0.1:8080/'));
  await assert.rejects(assertPublicUrl('http://169.254.169.254/latest/meta-data'));
  await assert.rejects(assertPublicUrl('file:///etc/passwd'));
});

test('HTTP API: replay, validation, run lifecycle, clear', async t => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (p, init = {}) => {
    const r = await fetch(base + p, { ...init, headers: { ...(init.headers || {}), cookie } });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return r;
  };
  const cfg = await (await call('/api/config')).json();
  assert.equal(cfg.search_available, true); assert.deepEqual(cfg.terminal_states, ['done', 'failed', 'interrupted', 'stopped']);
  const rp = await (await call('/api/runs/nike-replay')).json();
  assert.equal(rp.rows.length, 2); assert.equal(rp.live, false);
  assert.equal((await call('/api/runs/nike-replay/csv')).headers.get('content-type'), 'text/csv');
  assert.equal((await call('/runs/nike-replay/img/1693542465752505.jpg')).status, 200);
  assert.equal((await call('/%2e%2e/package.json')).status, 404);
  assert.equal((await call('/api/runs', { method: 'POST', body: '{"brands":[]}' })).status, 400);
  assert.equal((await call('/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['Nike'], country: 'XX' }) })).status, 400);
  assert.deepEqual(await (await call('/api/runs')).json(), []);

  const { id } = await (await call('/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['Nike'], country: 'US', per_brand: 1, reuse: true }) })).json();
  let snap;
  for (let i = 0; i < 50; i++) { snap = await (await call(`/api/runs/${id}/step`, { method: 'POST' })).json(); if (snap.terminal) break; await new Promise(r => setTimeout(r, 100)); }
  assert.equal(snap.state, 'done'); assert.equal(snap.ads.length, 1); assert.equal(snap.rows.length, 1);
  assert.equal(snap.meta.stats.judgments, 17); assert.equal(snap.meta.request.per_brand, 1);
  assert.equal((await (await call('/api/runs')).json()).length, 1);
  assert.equal((await call(`/api/runs/${id}/csv`)).status, 200);

  // another browser cannot see this run
  const other = await fetch(`${base}/api/runs/${id}`);
  assert.equal(other.status, 404);

  // reuse: second identical search is served from the 6h cache
  const again = await (await call('/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['Nike'], country: 'US', per_brand: 1, reuse: true }) })).json();
  let s2; for (let i = 0; i < 50; i++) { s2 = await (await call(`/api/runs/${again.id}/step`, { method: 'POST' })).json(); if (s2.terminal) break; await new Promise(r => setTimeout(r, 100)); }
  assert.equal(s2.rows[0].ad_id, snap.rows[0].ad_id); assert.equal(s2.meta.stats.state, undefined);

  assert.equal((await call(`/api/runs/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call('/api/runs', { method: 'DELETE' })).status, 200);
  assert.deepEqual(await (await call('/api/runs')).json(), []);
});

test('an unknown advertiser fails the run with a readable notice', async t => {
  await new Promise(r => server.listening ? r() : server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { id, cookie } = await (async () => {
    const r = await fetch(base + '/api/runs', { method: 'POST', body: JSON.stringify({ brands: ['Zzyzx Nonexistent'], country: 'US', per_brand: 1 }) });
    return { id: (await r.json()).id, cookie: r.headers.get('set-cookie').split(';')[0] };
  })();
  let snap; for (let i = 0; i < 50; i++) { snap = await (await fetch(`${base}/api/runs/${id}/step`, { method: 'POST', headers: { cookie } })).json(); if (snap.terminal) break; await new Promise(r => setTimeout(r, 100)); }
  assert.equal(snap.state, 'failed'); assert.match(snap.meta.stats.notice, /Offline demo mode/);
  server.close();
});

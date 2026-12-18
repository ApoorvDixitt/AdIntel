import crypto from 'node:crypto';
import { config } from './config.js';
import { TERMINAL_STATES } from './taxonomy.js';
import { parseBrandInput } from './brand-input.js';
import { resolvePage, fetchAds, fetchOne, toAd } from './collectors/index.js';
import { analyzeAd, addLandingPage } from './analysis/index.js';
import { saveRun, cacheGet, cachePut } from './store.js';

export const COUNTRIES = ['IN', 'US', 'GB', 'AE', 'SG', 'AU', 'CA', 'ALL'];
export const LIVE = new Map(); // run id -> run (in-memory while searching)
const MAX_LIVE = 3;

export function validateRequest(body) {
  const b = body || {};
  if (!Array.isArray(b.brands) || !b.brands.length) throw new Error('brands must be a non-empty list');
  if (b.brands.length > 20) throw new Error('at most 20 advertisers per search');
  const brands = [...new Set(b.brands.map(x => String(x).trim()).filter(Boolean))];
  if (!brands.length || brands.some(x => x.length > 500)) throw new Error('invalid advertiser');
  const country = String(b.country || 'IN').toUpperCase();
  if (!COUNTRIES.includes(country)) throw new Error('unsupported country: ' + country);
  const per = b.per_brand === undefined ? 0 : Number(b.per_brand);
  if (!Number.isInteger(per) || per < 0 || per > 1000) throw new Error('per_brand must be an integer 0-1000 (0 = unlimited)');
  brands.forEach(parseBrandInput); // throws on unreadable links
  return { brands, country, per_brand: per, reuse: b.reuse !== false };
}

export function startRun(client, request) {
  if ([...LIVE.values()].filter(r => !TERMINAL_STATES.includes(r.meta.stats.status)).length >= MAX_LIVE)
    throw Object.assign(new Error('Too many searches are running. Try again shortly.'), { status: 429 });
  const run = {
    client, stop: false, t0: Date.now(), ads: [], rows: [],
    meta: { id: crypto.randomUUID(), created: new Date().toISOString(), request, brands_found: [], stats: {
      status: 'scraping', notice: null, scraped: 0, pulled: 0, pages_read: 0, analysed: 0, judgments: 0, mismatches: 0, errors: 0,
      dropped: 0, duplicates: 0, browser_cost_est: 0, elapsed: 0, analysis_cost: 0, analysis_ms_total: 0, collection_cost_est: 0 } },
  };
  LIVE.set(run.meta.id, run);
  saveRun(client, run);
  execute(run).catch(e => finish(run, 'failed', e.message)).finally(() => setTimeout(() => LIVE.delete(run.meta.id), 60_000).unref());
  return run;
}

export function stopRun(run) { run.stop = true; }

export function snapshot(run) {
  const st = run.meta.stats;
  if (!TERMINAL_STATES.includes(st.status)) st.elapsed = +((Date.now() - run.t0) / 1000).toFixed(1);
  const terminal = TERMINAL_STATES.includes(st.status);
  return { meta: run.meta, ads: run.ads, rows: run.rows, state: st.status, terminal, live: !terminal };
}

function finish(run, status, notice) {
  const st = run.meta.stats;
  if (TERMINAL_STATES.includes(st.status)) return;
  st.status = status; st.elapsed = +((Date.now() - run.t0) / 1000).toFixed(1);
  if (notice) st.notice = notice;
  st.analysis_cost = +st.analysis_cost.toFixed(9);
  saveRun(run.client, run);
}

function addAd(run, ad, seen) {
  const st = run.meta.stats;
  st.scraped++;
  if (seen.has(ad.ad_id)) { st.duplicates++; return false; }
  seen.add(ad.ad_id);
  ad.preview_path = `/api/runs/${run.meta.id}/preview/${encodeURIComponent(ad.ad_id)}`;
  run.ads.push(ad); st.pulled++;
  if (ad.brand && !run.meta.brands_found.includes(ad.brand)) run.meta.brands_found.push(ad.brand);
  return true;
}

async function execute(run) {
  const { request: req } = run.meta, st = run.meta.stats, seen = new Set(), pending = [], errors = [];
  for (const input of req.brands) {
    if (run.stop) break;
    try {
      if (req.reuse) {
        const hit = cacheGet(input, req.country, req.per_brand);
        if (hit) {
          const rowById = new Map(hit.rows.map(r => [r.ad_id, r]));
          for (const ad of hit.ads) if (addAd(run, structuredClone(ad), seen)) {
            const row = rowById.get(ad.ad_id);
            if (row) { run.rows.push({ ...row, preview_path: run.ads.at(-1).preview_path }); tally(run, row); } else pending.push(run.ads.at(-1));
          }
          continue;
        }
      }
      const target = parseBrandInput(input), got = [];
      if (target.kind === 'ad_id') {
        const raw = await fetchOne(target.adId, req.country);
        const ad = toAd(raw); if (addAd(run, ad, seen)) { pending.push(ad); got.push(ad); }
      } else {
        const { pageId } = await resolvePage(target);
        for await (const raw of fetchAds({ pageId, country: req.country, limit: req.per_brand })) {
          if (run.stop) break;
          const ad = toAd(raw);
          if (addAd(run, ad, seen)) { pending.push(ad); got.push(ad); }
        }
      }
      st.collection_cost_est = +(st.collection_cost_est + got.length * 0.0003 / 2).toFixed(6);
      run.pendingCache = [...(run.pendingCache || []), { input, ads: got }];
    } catch (e) {
      st.errors++; errors.push(`${input}: ${e.message}`);
      st.notice = errors.join(' · ').slice(0, 400);
    }
    saveRun(run.client, run);
  }
  if (run.stop) return finish(run, 'stopped');
  if (!run.ads.length) return finish(run, 'failed', errors[0] || 'No active ads found for this search.');

  st.status = 'analysing';
  const queue = [...pending];
  await Promise.all(Array.from({ length: Math.min(config.concurrency, queue.length || 1) }, async () => {
    for (let ad; (ad = queue.shift()) && !run.stop;) await analyseOne(run, ad);
  }));
  if (run.stop) return finish(run, 'stopped');
  for (const { input, ads } of run.pendingCache || []) {
    const ids = new Set(ads.map(a => a.ad_id));
    cachePut(input, req.country, req.per_brand, ads, run.rows.filter(r => ids.has(r.ad_id) && !r.error));
  }
  finish(run, 'done');
}

function tally(run, row) {
  const st = run.meta.stats;
  st.analysed++; st.judgments += row.judgments || 0; st.analysis_cost += row.cost_usd || 0;
  st.analysis_ms_total += row.analysis_ms || 0;
  if (row.lp_status === 'ok') st.pages_read++;
  if (row.mismatch) st.mismatches++;
}

async function analyseOne(run, ad) {
  const st = run.meta.stats;
  try {
    const row = await analyzeAd(ad);
    const lp = await addLandingPage(row, ad);
    if (lp.error) { st.errors++; st.notice = 'Landing page judgment failed: ' + lp.error; }
    run.rows.push(row); tally(run, row);
  } catch (e) {
    st.errors++;
    run.rows.push({ ad_id: ad.ad_id, brand: ad.brand, error: e.message });
  }
  if (run.rows.length % 5 === 0) saveRun(run.client, run);
}

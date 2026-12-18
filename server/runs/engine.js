// Step-driven run engine, mirroring the original. Observed on the live site: a run that nobody polls does not progress
// (left alone 25 s it was still "scraping" with 0 ads), and each POST /api/runs/:id/step performs the next unit of work
// inside the request (one step took 2.8 s and collected the ads, the next took 29 s and analysed them).
// That is the pattern a serverless host such as ChatGPT Sites requires: no background workers, state in the database.
import { config } from '../config.js';
import { parseBrandInput } from '../lib/brand-input.js';
import { resolvePage, fetchAdsPage, fetchOne, toAd } from '../collectors/index.js';
import { analyseAd } from '../decisions/teardown.js';
import { checkLandingPage } from '../decisions/landing.js';
import * as store from './store.js';

export const COUNTRIES = ['IN', 'US', 'GB', 'AE', 'SG', 'AU', 'CA', 'ALL'];
const inFlight = new Map(); // run id -> promise; one step at a time per run (several tabs may poll)

export class RequestError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function validateRequest(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (!Array.isArray(b.brands) || !b.brands.length) throw new RequestError('brands must be a non-empty list');
  const brands = [...new Set(b.brands.map(x => String(x).trim()).filter(Boolean))];
  if (!brands.length) throw new RequestError('brands must be a non-empty list');
  if (brands.length > 20) throw new RequestError('at most 20 advertisers per search');
  if (brands.some(x => x.length > 500)) throw new RequestError('advertiser text is too long');
  const country = String(b.country ?? 'IN').toUpperCase();
  if (!COUNTRIES.includes(country)) throw new RequestError(`unsupported country: ${country}`);
  const perBrand = b.per_brand === undefined ? 0 : Number(b.per_brand);
  if (!Number.isInteger(perBrand) || perBrand < 0 || perBrand > 1000) throw new RequestError('per_brand must be an integer 0-1000 (0 = unlimited)');
  for (const x of brands) {
    try { parseBrandInput(x); } catch (e) { throw new RequestError(e.message); }
  }
  return { brands, country, per_brand: perBrand, reuse: b.reuse !== false };
}

export function startRun(client, request) {
  if (store.countActiveRuns(client) >= config.maxLiveRuns)
    throw new RequestError('You already have searches running. Stop one or wait for it to finish.', 429);
  const work = { phase: 'collect', ti: 0, queue: [], lpErrors: 0,
    targets: request.brands.map(input => ({ input, pageId: null, cursor: null, started: false, done: false, adIds: [], fromCache: false })) };
  return store.createRun(client, request, work);
}

export function snapshot(run) {
  const terminal = store.TERMINAL_STATES.includes(run.stats.status);
  return { meta: store.meta(run), ads: store.getAds(run.id), rows: store.getRows(run.id), state: run.stats.status, terminal, live: !terminal };
}

/** One poll: advance the run for up to config.stepBudgetMs, then return its snapshot. */
export async function step(client, id) {
  const run = store.getRun(client, id);
  if (!run) return null;
  if (!store.TERMINAL_STATES.includes(run.stats.status)) {
    if (!inFlight.has(id)) {
      const p = advance(run).finally(() => inFlight.delete(id));
      inFlight.set(id, p);
    }
    await inFlight.get(id);
  }
  return snapshot(store.getRun(client, id));
}

const elapsedOf = run => Math.round((Date.now() - Date.parse(run.created)) / 1000);

function finish(run, status, notice) {
  run.stats.status = status;
  run.stats.elapsed = elapsedOf(run);
  if (notice) run.stats.notice = notice;
  store.saveRun(run);
}

function noteError(run, message) {
  run.stats.errors++;
  run.stats.notice = message.slice(0, 400);
}

async function advance(run) {
  const deadline = Date.now() + config.stepBudgetMs;
  const fresh = () => store.getRun(run.client, run.id);
  do {
    if (fresh()?.stopRequested) return finish(run, 'stopped');
    if (run.work.phase === 'collect') await collectUnit(run);
    else await analyseUnit(run);
    run.stats.elapsed = elapsedOf(run);
    if (store.TERMINAL_STATES.includes(run.stats.status)) return;
    store.saveRun(run);
  } while (Date.now() < deadline);
}

function addAd(run, target, ad) {
  run.stats.scraped++;
  ad.preview_path = `/api/runs/${run.id}/preview/${encodeURIComponent(ad.ad_id)}`;
  if (!store.insertAd(run.id, ad)) return false; // duplicate across advertisers
  run.stats.pulled++;
  target.adIds.push(ad.ad_id);
  return true;
}

function tally(run, row) {
  if (row.error) return;
  run.stats.analysed++;
  run.stats.judgments += row.judgments || 0;
  run.stats.analysis_cost = Math.round((run.stats.analysis_cost + (row.cost_usd || 0)) * 1e9) / 1e9;
  if (row.lp_status === 'ok') run.stats.pages_read++;
  if (row.mismatch) run.stats.mismatches++;
}

async function collectUnit(run) {
  const { request } = run, w = run.work, target = w.targets[w.ti];
  if (!target) {
    w.phase = 'analyse';
    run.stats.status = 'analysing';
    if (!run.stats.pulled) finish(run, 'failed', run.stats.notice || 'No active ads found for this search.');
    return;
  }
  try {
    if (!target.started) {
      target.started = true;
      const hit = request.reuse && store.cacheGet(target.input, request.country, request.per_brand);
      if (hit) {
        const rowById = new Map(hit.rows.map(r => [r.ad_id, r]));
        for (const ad of hit.ads) if (addAd(run, target, structuredClone(ad))) {
          const row = rowById.get(ad.ad_id);
          if (row) { const copy = { ...row, preview_path: ad.preview_path }; store.upsertRow(run.id, copy); tally(run, copy); }
          else w.queue.push(ad.ad_id);
        }
        target.fromCache = true;
        target.done = true;
      } else {
        const parsed = parseBrandInput(target.input);
        if (parsed.kind === 'ad_id') {
          const ad = toAd(await fetchOne(parsed.adId, request.country));
          if (addAd(run, target, ad)) w.queue.push(ad.ad_id);
          target.done = true;
        } else {
          target.pageId = (await resolvePage(parsed)).pageId;
        }
      }
    } else {
      const { ads, cursor } = await fetchAdsPage({ pageId: target.pageId, country: request.country, cursor: target.cursor });
      const limit = request.per_brand > 0 ? request.per_brand : config.maxAdsPerBrand;
      for (const raw of ads) {
        if (target.adIds.length >= limit) break;
        const ad = toAd(raw);
        if (addAd(run, target, ad)) w.queue.push(ad.ad_id);
      }
      target.cursor = cursor;
      target.done = !cursor || target.adIds.length >= limit;
    }
  } catch (e) {
    noteError(run, `${target.input}: ${e.message}`);
    target.done = true;
  }
  if (target.done) w.ti++;
}

async function analyseOne(run, adId) {
  const ad = store.getAd(run.id, adId);
  let row;
  try {
    row = await analyseAd(ad);
    const lp = await checkLandingPage(ad);
    Object.assign(row, lp.fields);
    if (lp.cost) row.cost_usd = Math.round((row.cost_usd + lp.cost) * 1e9) / 1e9;
    if (lp.tokens) row.tokens += lp.tokens;
    if (lp.requests) row.requests += lp.requests;
    if (lp.judgments) row.judgments += lp.judgments;
    if (lp.error) noteError(run, `Landing page judgment failed for ad ${adId}: ${lp.error}`);
  } catch (e) {
    row = { ad_id: ad.ad_id, brand: ad.brand, error: e.message };
    noteError(run, `Analysis failed for ad ${adId}: ${e.message}`);
  }
  store.upsertRow(run.id, row);
  tally(run, row);
}

async function analyseUnit(run) {
  const w = run.work;
  if (!w.queue.length) {
    const rows = store.getRows(run.id), ads = store.getAds(run.id);
    for (const t of w.targets) {
      if (t.fromCache || !t.adIds.length) continue;
      const ids = new Set(t.adIds);
      const good = rows.filter(r => ids.has(r.ad_id) && !r.error);
      if (good.length === ids.size) store.cachePut(t.input, run.request.country, run.request.per_brand, ads.filter(a => ids.has(a.ad_id)), good);
    }
    const allFailed = rows.length && rows.every(r => r.error);
    return finish(run, allFailed ? 'failed' : 'done', allFailed ? run.stats.notice : undefined);
  }
  const batch = w.queue.splice(0, config.analysisConcurrency);
  await Promise.all(batch.map(id => analyseOne(run, id)));
}

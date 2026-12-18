// Run persistence. Runs belong to one browser (the `ad_session` cookie, as on the original).
import crypto from 'node:crypto';
import { config } from '../config.js';
import { openDb } from '../db.js';

export const TERMINAL_STATES = ['done', 'failed', 'interrupted', 'stopped'];
const ABANDONED_MS = 15 * 60 * 1000; // a run nobody has polled for this long is "interrupted"

let db;
export const getDb = () => (db ||= openDb(config.dbFile));
const J = s => JSON.parse(s);

export function newStats() {
  // Key order observed on the live original.
  return { status: 'scraping', analysed: 0, pulled: 0, scraped: 0, errors: 0, judgments: 0, elapsed: 0,
    mismatches: 0, pages_read: 0, analysis_cost: 0 };
}

export function createRun(client, request, work) {
  const run = { id: crypto.randomUUID(), client, created: new Date().toISOString(), request, stats: newStats(), work };
  getDb().prepare(`INSERT INTO runs (id, client, created, request, stats, work, touched_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(run.id, client, run.created, JSON.stringify(request), JSON.stringify(run.stats), JSON.stringify(work), Date.now());
  return run;
}

const fromRow = r => r && { id: r.id, client: r.client, created: r.created, request: J(r.request), stats: J(r.stats),
  work: J(r.work), stopRequested: !!r.stop_requested, cleared: !!r.cleared, touchedAt: r.touched_at };

export function getRun(client, id) {
  const run = fromRow(getDb().prepare('SELECT * FROM runs WHERE id = ? AND client = ?').get(id, client));
  if (run) expireIfAbandoned(run);
  return run;
}

function expireIfAbandoned(run) {
  if (TERMINAL_STATES.includes(run.stats.status) || Date.now() - run.touchedAt < ABANDONED_MS) return;
  run.stats.status = 'interrupted';
  run.stats.notice = 'This search stopped because nobody had it open. Run it again to continue.';
  saveRun(run, { touch: false });
}

export function saveRun(run, { touch = true } = {}) {
  getDb().prepare('UPDATE runs SET stats = ?, work = ?, touched_at = CASE WHEN ? THEN ? ELSE touched_at END WHERE id = ?')
    .run(JSON.stringify(run.stats), JSON.stringify(run.work), touch ? 1 : 0, Date.now(), run.id);
}

export const meta = run => ({ id: run.id, created: run.created, request: run.request, stats: run.stats });

export function listRuns(client) {
  return getDb().prepare('SELECT * FROM runs WHERE client = ? AND cleared = 0 ORDER BY created DESC LIMIT 100').all(client)
    .map(fromRow).map(r => { expireIfAbandoned(r); return meta(r); });
}

export function countActiveRuns(client) {
  return listRuns(client).filter(m => !TERMINAL_STATES.includes(m.stats.status)).length;
}

export function requestStop(client, id) {
  return getDb().prepare('UPDATE runs SET stop_requested = 1 WHERE id = ? AND client = ?').run(id, client).changes > 0;
}

/** Hide a run from Recent. Nothing is deleted, so it can be restored (the original moves it to runs/.cleared/). */
export function clearRun(client, id) {
  return getDb().prepare('UPDATE runs SET cleared = 1 WHERE id = ? AND client = ? AND cleared = 0').run(id, client).changes > 0;
}
export function clearFinishedRuns(client) {
  const states = TERMINAL_STATES.map(() => '?').join(',');
  getDb().prepare(`UPDATE runs SET cleared = 1 WHERE client = ? AND json_extract(stats, '$.status') IN (${states})`).run(client, ...TERMINAL_STATES);
}

// ---- ads and rows, kept in arrival order ----
export function insertAd(runId, ad) {
  const r = getDb().prepare(`INSERT OR IGNORE INTO ads (run_id, seq, ad_id, data)
    VALUES (?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM ads WHERE run_id = ?), ?, ?)`).run(runId, runId, ad.ad_id, JSON.stringify(ad));
  return r.changes > 0; // false = duplicate ad in this run
}
export function upsertRow(runId, row) {
  getDb().prepare(`INSERT INTO rows (run_id, seq, ad_id, data)
    VALUES (?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM rows WHERE run_id = ?), ?, ?)
    ON CONFLICT (run_id, ad_id) DO UPDATE SET data = excluded.data`).run(runId, runId, row.ad_id, JSON.stringify(row));
}
export const getAds = runId => getDb().prepare('SELECT data FROM ads WHERE run_id = ? ORDER BY seq').all(runId).map(r => J(r.data));
export const getRows = runId => getDb().prepare('SELECT data FROM rows WHERE run_id = ? ORDER BY seq').all(runId).map(r => J(r.data));
export function getAd(runId, adId) {
  const r = getDb().prepare('SELECT data FROM ads WHERE run_id = ? AND ad_id = ?').get(runId, adId);
  return r ? J(r.data) : null;
}

// ---- "Reuse recent results (6h)" ----
const cacheKey = (input, country, perBrand) => crypto.createHash('sha256')
  .update(JSON.stringify([String(input).trim().toLowerCase(), country, perBrand, config.decisionsProvider, config.decisionsModel])).digest('hex');
export function cacheGet(input, country, perBrand) {
  const r = getDb().prepare('SELECT * FROM reuse_cache WHERE key = ?').get(cacheKey(input, country, perBrand));
  if (!r || Date.now() - r.saved > config.reuseTtlMs) return null;
  return { ads: J(r.ads), rows: J(r.rows) };
}
export function cachePut(input, country, perBrand, ads, rows) {
  getDb().prepare('INSERT OR REPLACE INTO reuse_cache (key, saved, ads, rows) VALUES (?, ?, ?, ?)')
    .run(cacheKey(input, country, perBrand), Date.now(), JSON.stringify(ads), JSON.stringify(rows));
}

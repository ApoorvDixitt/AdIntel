// File-backed run storage, scoped per browser (cookie). Removing a run moves it to .cleared/ instead of deleting it,
// matching the comment in the original front end ("restorable, never deletes").
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { TERMINAL_STATES } from './taxonomy.js';

const dir = (...p) => path.join(config.dataDir, ...p);
const ID_RE = /^[0-9a-f-]{36}$/;
export const validId = id => ID_RE.test(id);
export const validClient = c => /^[0-9a-f-]{36}$/.test(c || '');

export function saveRun(client, run) {
  const d = dir('runs', client);
  fs.mkdirSync(d, { recursive: true });
  const tmp = path.join(d, run.meta.id + '.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify({ meta: run.meta, ads: run.ads, rows: run.rows }));
  fs.renameSync(tmp, path.join(d, run.meta.id + '.json'));
}
export function loadRun(client, id) {
  if (!validClient(client) || !validId(id)) return null;
  try { return JSON.parse(fs.readFileSync(dir('runs', client, id + '.json'), 'utf8')); } catch { return null; }
}
export function listRuns(client) {
  if (!validClient(client)) return [];
  let files = [];
  try { files = fs.readdirSync(dir('runs', client)).filter(f => f.endsWith('.json')); } catch { return []; }
  return files.map(f => { try { return JSON.parse(fs.readFileSync(dir('runs', client, f), 'utf8')).meta; } catch { return null; } })
    .filter(Boolean).sort((a, b) => (a.created < b.created ? 1 : -1));
}
export function archiveRun(client, id) {
  const from = dir('runs', client, id + '.json');
  if (!fs.existsSync(from)) return false;
  fs.mkdirSync(dir('runs', client, '.cleared'), { recursive: true });
  fs.renameSync(from, dir('runs', client, '.cleared', id + '.json'));
  return true;
}
/** Runs left non-terminal by a crash or restart are marked interrupted. */
export function markInterrupted() {
  const root = dir('runs');
  if (!fs.existsSync(root)) return;
  for (const client of fs.readdirSync(root)) for (const m of listRuns(client)) {
    if (TERMINAL_STATES.includes(m.stats?.status)) continue;
    const run = loadRun(client, m.id);
    if (!run) continue;
    run.meta.stats.status = 'interrupted';
    run.meta.stats.notice = 'The app was closed before this search finished.';
    saveRun(client, run);
  }
}

// ---- reuse cache: (advertiser, country, per_brand) -> ads + rows, valid for REUSE_TTL_HOURS ----
const cacheKey = (brand, country, perBrand) => crypto.createHash('sha1').update(JSON.stringify([brand.toLowerCase(), country, perBrand, config.analyzer])).digest('hex');
export function cacheGet(brand, country, perBrand) {
  const f = dir('cache', cacheKey(brand, country, perBrand) + '.json');
  try {
    const v = JSON.parse(fs.readFileSync(f, 'utf8'));
    return Date.now() - v.saved <= config.reuseTtlMs ? v : null;
  } catch { return null; }
}
export function cachePut(brand, country, perBrand, ads, rows) {
  fs.mkdirSync(dir('cache'), { recursive: true });
  fs.writeFileSync(dir('cache', cacheKey(brand, country, perBrand) + '.json'), JSON.stringify({ saved: Date.now(), ads, rows }));
}

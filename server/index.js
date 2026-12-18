import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { LP_STATUS, TERMINAL_STATES } from './taxonomy.js';
import { collectorName } from './collectors/index.js';
import { analyzerName } from './analysis/index.js';
import { LIVE, startRun, stopRun, snapshot, validateRequest } from './pipeline.js';
import { saveRun, loadRun, listRuns, archiveRun, markInterrupted, validId, validClient } from './store.js';
import { rowsToCsv } from './csv.js';
import { safeFetch } from './net.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.avif': 'image/avif', '.webp': 'image/webp', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json' };
const BASE_HEADERS = { 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' };
const REPLAY = 'nike-replay';
let replay;
const replayData = () => (replay ||= JSON.parse(fs.readFileSync(config.replayFile, 'utf8')));

const send = (res, status, body, headers = {}) => { res.writeHead(status, { ...BASE_HEADERS, ...headers }); res.end(body); };
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'content-type': 'application/json', 'cache-control': 'no-store' });

function clientOf(req, res) {
  const m = /(?:^|;\s*)adintel_client=([0-9a-f-]{36})/.exec(req.headers.cookie || '');
  if (m) return m[1];
  const id = crypto.randomUUID();
  res.setHeader('set-cookie', `adintel_client=${id}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`);
  return id;
}
async function readBody(req, limit = 64 * 1024) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('request body too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}

/** The run as the client may see it: live in memory, else from disk, else the bundled replay. */
function getRun(client, id) {
  if (id === REPLAY) return replayData();
  const live = LIVE.get(id);
  if (live && live.client === client) return snapshot(live);
  const saved = loadRun(client, id);
  if (!saved) return null;
  const st = saved.meta.stats.status, terminal = TERMINAL_STATES.includes(st);
  return { meta: saved.meta, ads: saved.ads, rows: saved.rows, state: st, terminal, live: false };
}

const PREVIEW_HOSTS = /(^|\.)(fbcdn\.net|facebook\.com|fbsbx\.com|cdninstagram\.com)$/i;
async function preview(res, run, adId) {
  const ad = run.ads.find(a => a.ad_id === adId);
  if (!ad) return json(res, 404, {});
  const sources = [...(ad.image_urls || []), ad.video_thumbnail_url, ...(ad.cards || []).map(c => c.image), ad.page_avatar].filter(Boolean);
  for (const src of sources) {
    try {
      if (!PREVIEW_HOSTS.test(new URL(src).hostname)) continue;
      const r = await safeFetch(src, { timeoutMs: 10000, maxBytes: 4_000_000, headers: { accept: 'image/*' } });
      const type = r.headers.get('content-type') || '';
      if (r.status === 200 && type.startsWith('image/')) return send(res, 200, r.body, { 'content-type': type, 'cache-control': 'private, max-age=86400' });
    } catch { /* try the next source */ }
  }
  return json(res, 404, {});
}

async function api(req, res, url) {
  const client = clientOf(req, res);
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"
  const [head, id, action, extra] = parts;
  const method = req.method;

  if (head === 'config' && method === 'GET') {
    return json(res, 200, { search_available: true, estimated_usd_per_ad: config.estimatedUsdPerAd, terminal_states: TERMINAL_STATES, lp_labels: LP_STATUS });
  }
  if (head !== 'runs') return json(res, 404, {});

  if (!id) {
    if (method === 'GET') return json(res, 200, listRuns(client).map(m => (LIVE.get(m.id)?.client === client ? LIVE.get(m.id).meta : m)));
    if (method === 'POST') {
      let request;
      try { request = validateRequest(JSON.parse((await readBody(req)) || '{}')); }
      catch (e) { return send(res, e.status || 400, e.message, { 'content-type': 'text/plain; charset=utf-8' }); }
      try { return json(res, 200, { id: startRun(client, request).meta.id }); }
      catch (e) { return send(res, e.status || 500, e.message, { 'content-type': 'text/plain; charset=utf-8' }); }
    }
    if (method === 'DELETE') { // clear every finished search; running ones stay
      for (const m of listRuns(client)) if (TERMINAL_STATES.includes(m.stats?.status)) archiveRun(client, m.id);
      return json(res, 200, { ok: true });
    }
    return json(res, 405, {});
  }

  if (id !== REPLAY && !validId(id)) return json(res, 404, {});
  if (!action) {
    if (method === 'GET') { const run = getRun(client, id); return run ? json(res, 200, run) : json(res, 404, {}); }
    if (method === 'DELETE') {
      if (id === REPLAY) return json(res, 404, {});
      const live = LIVE.get(id);
      if (live?.client === client && !TERMINAL_STATES.includes(live.meta.stats.status)) return json(res, 409, {});
      return archiveRun(client, id) ? json(res, 200, { ok: true }) : json(res, 404, {});
    }
    return json(res, 405, {});
  }
  if (action === 'step' && method === 'POST') { // one poll tick: current snapshot of the run
    const run = getRun(client, id);
    return run ? json(res, 200, run) : json(res, 404, {});
  }
  if (action === 'stop' && method === 'POST') {
    const live = LIVE.get(id);
    if (live?.client !== client) return json(res, 404, {});
    stopRun(live);
    return json(res, 200, { ok: true });
  }
  if (action === 'csv' && method === 'GET') {
    const run = getRun(client, id);
    if (!run) return json(res, 404, {});
    return send(res, 200, rowsToCsv(run.rows.filter(r => !r.error)), { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="outskill-adintel.csv"', 'cache-control': 'no-store' });
  }
  if (action === 'preview' && method === 'GET' && extra) {
    const run = getRun(client, id);
    return run ? preview(res, run, extra) : json(res, 404, {});
  }
  return json(res, 404, {});
}

function serveStatic(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, {});
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.join(config.publicDir, path.normalize(rel));
  if (!file.startsWith(config.publicDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return json(res, 404, {});
  const body = fs.readFileSync(file);
  send(res, 200, req.method === 'HEAD' ? '' : body, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-length': body.length });
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, e.status || 500, { error: 'internal error' });
    else res.end();
  }
});

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('server/index.js')) {
  markInterrupted();
  server.listen(config.port, config.host, () =>
    console.log(`AdIntel on http://${config.host}:${config.port}  collector=${collectorName} analyzer=${analyzerName}`));
}

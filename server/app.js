// HTTP routes. Every /api route, status code and header below was observed on the original unless noted.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { LP_LABELS } from './lib/labels.js';
import { rowsToCsv } from './lib/csv.js';
import { safeFetch } from './lib/net.js';
import * as store from './runs/store.js';
import { startRun, step, snapshot, validateRequest, RequestError } from './runs/engine.js';

const REPLAY_ID = 'nike-replay';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.avif': 'image/avif', '.webp': 'image/webp', '.woff2': 'font/woff2', '.jpg': 'image/jpeg',
  '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const BASE_HEADERS = { 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' };
// Image proxy is limited to Meta's CDNs (rebuild hardening; the original's allow-list is not observable).
const PREVIEW_HOSTS = /(^|\.)(fbcdn\.net|facebook\.com|fbsbx\.com|cdninstagram\.com)$/i;

let replay;
const replayRun = () => (replay ||= JSON.parse(fs.readFileSync(config.replayFile, 'utf8')));

const send = (res, status, body, headers = {}) => { res.writeHead(status, { ...BASE_HEADERS, ...headers }); res.end(body); };
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'content-type': 'application/json', 'cache-control': 'no-store' });
const text = (res, status, msg) => send(res, status, msg, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });

/** The browser identity runs are scoped to. Same cookie name and lifetime as the original (HttpOnly, 1 year). */
function sessionOf(req, res) {
  const m = /(?:^|;\s*)ad_session=([0-9a-f-]{36})(?:;|$)/.exec(req.headers.cookie || '');
  if (m && UUID.test(m[1])) return m[1];
  const id = crypto.randomUUID();
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('set-cookie', `ad_session=${id}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`);
  return id;
}

async function readJson(req, limit = 64 * 1024) {
  let size = 0; const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new RequestError('request body too large', 413);
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new RequestError('request body is not valid JSON'); }
}

function readRun(client, id) {
  if (id === REPLAY_ID) return replayRun();
  const run = store.getRun(client, id);
  return run && !run.cleared ? snapshot(run) : null;
}

// Offline fixture ads point at Meta CDN links that have expired; their images ship with the replay.
function bundledImage(adId) {
  if (!/^\d+$/.test(adId)) return null;
  const file = path.join(config.publicDir, 'runs', REPLAY_ID, 'img', `${adId}.jpg`);
  return fs.existsSync(file) ? file : null;
}

async function preview(res, run, adId) {
  const ad = run.ads.find(a => a.ad_id === adId);
  if (!ad) return json(res, 404, {});
  const image = (body, type) => send(res, 200, body, { 'content-type': type, 'cache-control': 'private, max-age=86400' });
  const bundled = bundledImage(adId);
  if (bundled && config.collector === 'fixture') return image(fs.readFileSync(bundled), 'image/jpeg');
  const sources = [...(ad.image_urls || []), ad.video_thumbnail_url, ...(ad.cards || []).map(c => c.image), ad.page_avatar].filter(Boolean);
  for (const src of sources) {
    try {
      if (!PREVIEW_HOSTS.test(new URL(src).hostname)) continue;
      const r = await safeFetch(src, { timeoutMs: 10_000, maxBytes: 5_000_000, headers: { accept: 'image/*' } });
      const type = r.headers.get('content-type') || '';
      if (r.status === 200 && type.startsWith('image/')) return image(r.body, type);
    } catch { /* expired or blocked: try the next source */ }
  }
  return bundled ? image(fs.readFileSync(bundled), 'image/jpeg') : json(res, 404, {});
}

async function api(req, res, url) {
  const client = sessionOf(req, res);
  const [, , head, id, action, extra] = url.pathname.split('/'); // "", "api", head, id, action, extra
  const method = req.method;

  if (head === 'config' && !id) {
    if (method !== 'GET') return json(res, 405, {});
    return json(res, 200, { search_available: true, estimated_usd_per_ad: config.estimatedUsdPerAd,
      terminal_states: store.TERMINAL_STATES, lp_labels: LP_LABELS });
  }
  if (head !== 'runs') return json(res, 404, {});

  if (!id) {
    if (method === 'GET') return json(res, 200, store.listRuns(client));
    if (method === 'POST') return json(res, 200, { id: startRun(client, validateRequest(await readJson(req))).id });
    if (method === 'DELETE') { store.clearFinishedRuns(client); return json(res, 200, { ok: true }); }
    return json(res, 405, {});
  }
  if (id !== REPLAY_ID && !UUID.test(id)) return json(res, 404, {});

  if (!action) {
    if (method === 'GET') { const run = readRun(client, id); return run ? json(res, 200, run) : json(res, 404, {}); }
    if (method === 'DELETE') {
      const run = id === REPLAY_ID ? null : store.getRun(client, id);
      if (!run || run.cleared) return json(res, 404, {});
      if (!store.TERMINAL_STATES.includes(run.stats.status)) return json(res, 409, {});
      store.clearRun(client, id);
      return json(res, 200, { ok: true });
    }
    return json(res, 405, {});
  }
  if (action === 'step' && !extra) {
    if (method !== 'POST') return json(res, 405, {});
    if (id === REPLAY_ID) return json(res, 404, {});
    const snap = await step(client, id);
    return snap ? json(res, 200, snap) : json(res, 404, {});
  }
  if (action === 'stop' && !extra) {
    if (method !== 'POST') return json(res, 405, {});
    return store.requestStop(client, id) ? json(res, 200, { ok: true }) : json(res, 404, {});
  }
  if (action === 'csv' && !extra && method === 'GET') {
    const run = readRun(client, id);
    if (!run) return json(res, 404, {});
    return send(res, 200, rowsToCsv(run.rows.filter(r => !r.error)), {
      'content-type': 'text/csv', 'content-disposition': 'attachment; filename="adintel.csv"', 'cache-control': 'no-store' });
  }
  if (action === 'preview' && extra && method === 'GET') {
    const run = readRun(client, id);
    return run ? preview(res, run, decodeURIComponent(extra)) : json(res, 404, {});
  }
  return json(res, 404, {});
}

function serveStatic(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, {});
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return json(res, 400, {}); }
  if (rel === '/') rel = '/index.html';
  const file = path.join(config.publicDir, path.normalize(rel));
  if (!file.startsWith(config.publicDir + path.sep)) return json(res, 404, {});
  let stat;
  try { stat = fs.statSync(file); } catch { return json(res, 404, {}); }
  if (!stat.isFile()) return json(res, 404, {});
  const headers = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-length': stat.size,
    'cache-control': rel === '/index.html' ? 'no-cache' : 'public, max-age=300' };
  if (req.method === 'HEAD') return send(res, 200, undefined, headers);
  res.writeHead(200, { ...BASE_HEADERS, ...headers });
  fs.createReadStream(file).pipe(res);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      return serveStatic(req, res, url);
    } catch (e) {
      if (e instanceof RequestError) return text(res, e.status, e.message); // the client shows this text verbatim
      console.error(`[${req.method} ${req.url}]`, e);
      if (!res.headersSent) json(res, 500, { error: 'internal error' });
      else res.end();
    }
  });
}

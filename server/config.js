import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(+v) ? +v : d);
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));
const env = process.env;

const scrapeKey = env.SCRAPECREATORS_API_KEY || '';
const openaiKey = env.OPENAI_API_KEY || '';

export const config = {
  port: num(env.PORT, 8080),
  host: env.HOST || '127.0.0.1',
  publicDir: path.join(ROOT, 'public'),
  dataDir: path.resolve(ROOT, env.DATA_DIR || './data/store'),
  replayFile: path.join(ROOT, 'data', 'nike-replay.json'),
  collector: (env.COLLECTOR || 'auto') === 'auto' ? (scrapeKey ? 'scrapecreators' : 'fixture') : env.COLLECTOR,
  scrapeKey,
  scrapeBase: env.SCRAPECREATORS_BASE_URL || 'https://api.scrapecreators.com',
  estimatedUsdPerAd: num(env.ESTIMATED_USD_PER_AD, 0.00035),
  maxAdsPerBrand: num(env.MAX_ADS_PER_BRAND, 300),
  analyzer: (env.ANALYZER || 'auto') === 'auto' ? (openaiKey ? 'openai' : 'heuristic') : env.ANALYZER,
  openaiKey,
  openaiBase: (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
  openaiModel: env.OPENAI_MODEL || 'gpt-4.1-nano',
  priceInPerM: num(env.OPENAI_PRICE_IN_PER_M, 0.10),
  priceOutPerM: num(env.OPENAI_PRICE_OUT_PER_M, 0.40),
  sendImage: bool(env.ANALYZER_SEND_IMAGE, true),
  concurrency: Math.max(1, num(env.ANALYZER_CONCURRENCY, 4)),
  landingPages: bool(env.LANDING_PAGES, true),
  landingTimeoutMs: num(env.LANDING_TIMEOUT_MS, 12000),
  reuseTtlMs: num(env.REUSE_TTL_HOURS, 6) * 3600 * 1000,
};

if (config.collector === 'scrapecreators' && !config.scrapeKey)
  throw new Error('COLLECTOR=scrapecreators requires SCRAPECREATORS_API_KEY');
if (config.analyzer === 'openai' && !config.openaiKey)
  throw new Error('ANALYZER=openai requires OPENAI_API_KEY');

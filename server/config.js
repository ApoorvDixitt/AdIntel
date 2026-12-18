import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile) && !process.env.ADINTEL_SKIP_DOTENV) process.loadEnvFile(envFile);

const env = process.env;
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(+v) ? +v : d);
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));
const pick = (value, auto) => (!value || value === 'auto' ? auto : value);

const scrapeKey = env.SCRAPECREATORS_API_KEY || '';
const openrouterKey = env.OPENROUTER_API_KEY || '';
const typesafeKey = env.TYPESAFE_API_KEY || '';

// Decision provider: OpenRouter's Decisions API, TypeSafe's own API, or the offline rule-based stand-in.
const decisionsProvider = pick(env.DECISIONS_PROVIDER, openrouterKey ? 'openrouter' : typesafeKey ? 'typesafe' : 'offline');

export const config = Object.freeze({
  port: num(env.PORT, 8080),
  host: env.HOST || '127.0.0.1',
  publicDir: path.join(ROOT, 'public'),
  dbFile: path.resolve(ROOT, env.DATABASE_FILE || './data/adintel.sqlite'),
  replayFile: path.join(ROOT, 'data', 'nike-replay.json'),

  collector: pick(env.COLLECTOR, scrapeKey ? 'scrapecreators' : 'fixture'),
  scrapeKey,
  scrapeBase: (env.SCRAPECREATORS_BASE_URL || 'https://api.scrapecreators.com').replace(/\/$/, ''),
  maxAdsPerBrand: num(env.MAX_ADS_PER_BRAND, 300),
  collectionUsdPerAd: num(env.COLLECTION_USD_PER_AD, 0.00015),

  decisionsProvider,
  decisionsKey: decisionsProvider === 'typesafe' ? typesafeKey : openrouterKey,
  decisionsUrl: env.DECISIONS_URL
    || (decisionsProvider === 'typesafe' ? 'https://api.typesafe.ai/v1/systemone' : 'https://openrouter.ai/api/v1/decisions'),
  decisionsModel: env.DECISIONS_MODEL || (decisionsProvider === 'typesafe' ? 'jev-latest' : 'typesafe/jev-1.14'),
  // Jev bills input tokens only. Every cost in the original equals input tokens x $0.042 / 1M exactly.
  // Used when the provider's response carries no usage.cost (TypeSafe direct).
  usdPerMillionInput: num(env.DECISIONS_USD_PER_M_INPUT, 0.042),
  estimatedUsdPerAd: num(env.ESTIMATED_USD_PER_AD, 0.00035),
  sendCreativeImage: bool(env.SEND_CREATIVE_IMAGE, false),
  analysisConcurrency: Math.max(1, num(env.ANALYSIS_CONCURRENCY, 4)),

  landingPages: bool(env.LANDING_PAGES, true),
  landingTimeoutMs: num(env.LANDING_TIMEOUT_MS, 12000),

  // One POST /step does work until this budget is spent, then returns (the original's serverless pattern).
  stepBudgetMs: num(env.STEP_BUDGET_MS, 8000),
  maxLiveRuns: num(env.MAX_LIVE_RUNS, 3),
  reuseTtlMs: num(env.REUSE_TTL_HOURS, 6) * 3600 * 1000,
});

if (config.collector === 'scrapecreators' && !config.scrapeKey)
  throw new Error('COLLECTOR=scrapecreators requires SCRAPECREATORS_API_KEY');
if (config.decisionsProvider !== 'offline' && !config.decisionsKey)
  throw new Error(`DECISIONS_PROVIDER=${config.decisionsProvider} requires ${config.decisionsProvider === 'typesafe' ? 'TYPESAFE_API_KEY' : 'OPENROUTER_API_KEY'}`);
if (!['scrapecreators', 'fixture'].includes(config.collector)) throw new Error('COLLECTOR must be scrapecreators or fixture');
if (!['openrouter', 'typesafe', 'offline'].includes(config.decisionsProvider))
  throw new Error('DECISIONS_PROVIDER must be openrouter, typesafe or offline');

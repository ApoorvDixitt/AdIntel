// SQLite through Node's built-in node:sqlite. The original runs on ChatGPT Sites, whose database is Cloudflare D1
// (SQLite), so the same schema ports to D1 unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  id             TEXT PRIMARY KEY,
  client         TEXT NOT NULL,
  created        TEXT NOT NULL,
  request        TEXT NOT NULL,          -- JSON {brands, country, per_brand, reuse}
  stats          TEXT NOT NULL,          -- JSON, the shape /api/runs returns
  work           TEXT NOT NULL,          -- JSON, resumable engine state
  stop_requested INTEGER NOT NULL DEFAULT 0,
  cleared        INTEGER NOT NULL DEFAULT 0,
  touched_at     INTEGER NOT NULL        -- ms, last step; used to mark abandoned runs interrupted
);
CREATE INDEX IF NOT EXISTS runs_client ON runs (client, cleared, created);
CREATE TABLE IF NOT EXISTS ads (
  run_id TEXT NOT NULL, seq INTEGER NOT NULL, ad_id TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (run_id, ad_id)
);
CREATE TABLE IF NOT EXISTS rows (
  run_id TEXT NOT NULL, seq INTEGER NOT NULL, ad_id TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (run_id, ad_id)
);
CREATE TABLE IF NOT EXISTS reuse_cache (
  key TEXT PRIMARY KEY, saved INTEGER NOT NULL, ads TEXT NOT NULL, rows TEXT NOT NULL
);`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

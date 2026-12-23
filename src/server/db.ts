import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

// Every business row carries user_id, so more people can join later without a migration.
// shortcut: SQLite in one process, fine for a household; move to PostgreSQL when several app instances must run.
const MIGRATIONS = [`
  CREATE TABLE users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL,
    must_change INTEGER NOT NULL DEFAULT 0, settings TEXT NOT NULL DEFAULT '{}', ai_key TEXT, created_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires_at INTEGER NOT NULL) STRICT;
  CREATE TABLE api_tokens (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, label TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, last_used_at TEXT
  ) STRICT;
  CREATE TABLE items (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('processing','review','active','archived')),
    attrs TEXT NOT NULL, images TEXT NOT NULL, problem TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX items_user ON items (user_id, status);
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items ON DELETE CASCADE, user_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('process','studio')), attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
    UNIQUE (item_id, kind)
  ) STRICT;
  CREATE TABLE outfits (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
    name TEXT NOT NULL, item_ids TEXT NOT NULL, created_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE ratings (
    user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, outfit_key TEXT NOT NULL, value INTEGER NOT NULL CHECK (value IN (-1, 1)),
    updated_at TEXT NOT NULL, PRIMARY KEY (user_id, outfit_key)
  ) STRICT;
  CREATE TABLE wears (
    user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, date TEXT NOT NULL, item_ids TEXT NOT NULL, PRIMARY KEY (user_id, date)
  ) STRICT;
  CREATE TABLE trips (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, data TEXT NOT NULL, created_at TEXT NOT NULL
  ) STRICT;
`, `
  ALTER TABLE users ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET admin = 1 WHERE id = (SELECT id FROM users ORDER BY created_at LIMIT 1);
  CREATE TABLE invites (
    id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
    label TEXT NOT NULL, user_id TEXT REFERENCES users ON DELETE CASCADE, created_at TEXT NOT NULL, expires_at INTEGER NOT NULL
  ) STRICT;
`];

export class Db {
  readonly raw: DatabaseSync;

  constructor(dir: string) {
    if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
    this.raw = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'zwirn.db'));
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    const { user_version: version } = this.get<{ user_version: number }>('PRAGMA user_version')!;
    for (let v = version; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.raw.exec(MIGRATIONS[v]);
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  get<T>(sql: string, ...args: SQLInputValue[]): T | undefined {
    return this.raw.prepare(sql).get(...args) as T | undefined;
  }
  all<T>(sql: string, ...args: SQLInputValue[]): T[] {
    return this.raw.prepare(sql).all(...args) as T[];
  }
  /** Returns the number of changed rows. */
  run(sql: string, ...args: SQLInputValue[]): number {
    return Number(this.raw.prepare(sql).run(...args).changes);
  }
  tx<T>(fn: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.raw.exec('COMMIT');
      return r;
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    }
  }
}

export const now = () => new Date().toISOString();

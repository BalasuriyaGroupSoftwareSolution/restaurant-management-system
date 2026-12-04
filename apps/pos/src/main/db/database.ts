import Database from 'better-sqlite3-multiple-ciphers';
import { POS_MIGRATIONS, type PosMigration } from './migrations.js';

export type PosDatabase = Database.Database;

/**
 * Opens (or creates) the till's database, encrypted with SQLCipher.
 *
 * The key is 32 random bytes made on first start and kept by KeyStore,
 * protected by Windows DPAPI for this Windows user. A copy of the database
 * file on another PC is unreadable: that PC cannot unprotect the key.
 */
export function openPosDatabase(file: string, keyHex: string, migrations: readonly PosMigration[] = POS_MIGRATIONS): PosDatabase {
  if (!/^[0-9a-f]{64}$/.test(keyHex)) throw new Error('Database key must be 32 bytes in hex');
  const db = new Database(file);
  try {
    db.pragma(`cipher='sqlcipher'`);
    db.pragma(`legacy=4`);
    db.pragma(`key="x'${keyHex}'"`);
    // Fails here ("file is not a database") if the key is wrong.
    db.prepare('SELECT count(*) FROM sqlite_master').get();
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL'); // never lose a committed order to a power cut
    db.pragma('foreign_keys = ON');
    runMigrations(db, migrations);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function runMigrations(db: PosDatabase, migrations: readonly PosMigration[]): number[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`);
  const done = new Set(
    (db.prepare('SELECT id FROM schema_migrations').all() as { id: number }[]).map((r) => r.id),
  );
  const applied: number[] = [];
  for (const m of [...migrations].sort((a, b) => a.id - b.id)) {
    if (done.has(m.id)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, new Date().toISOString());
    })();
    applied.push(m.id);
  }
  return applied;
}

export function getMeta(db: PosDatabase, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMeta(db: PosDatabase, key: string, value: string | null): void {
  if (value === null) db.prepare('DELETE FROM meta WHERE key = ?').run(key);
  else db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function audit(db: PosDatabase, action: string, staffId: string | null, detail?: unknown): void {
  db.prepare('INSERT INTO audit_log (at, staff_id, action, detail) VALUES (?, ?, ?, ?)').run(
    new Date().toISOString(),
    staffId,
    action,
    detail === undefined ? null : JSON.stringify(detail),
  );
}

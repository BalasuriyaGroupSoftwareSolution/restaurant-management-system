import type { KeyStore } from '../../../pos/src/main/secrets';
import Database from './shims/sqlite';

/**
 * Where a tablet keeps its device secret: its own small file, so restoring a
 * till backup never brings back an old secret. The browser lets only this
 * website read it; disabling the till on the Tills page makes it useless.
 */
export function browserKeyStore(): KeyStore {
  const db = new Database('keys.db');
  db.exec('CREATE TABLE IF NOT EXISTS secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const keys: Pick<KeyStore, 'get' | 'set' | 'delete' | 'databaseKey'> = {
    get: (name) => (db.prepare('SELECT value FROM secrets WHERE name = ?').get(name) as { value: string } | undefined)?.value ?? null,
    set: (name, value) => void db.prepare('INSERT INTO secrets (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value').run(name, value),
    delete: (name) => void db.prepare('DELETE FROM secrets WHERE name = ?').run(name),
    databaseKey: () => '0'.repeat(64), // unused: see pragma() in shims/sqlite.ts
  };
  return keys as KeyStore;
}

import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import Database from 'better-sqlite3-multiple-ciphers';
import { openPosDatabase, runMigrations, setMeta, getMeta } from './database.js';
import { POS_MIGRATIONS } from './migrations.js';
import { FakeProtector, keyStore, tempDir } from '../test-helpers.js';

describe('POS database', () => {
  it('is encrypted: the file has no plain text and cannot be opened without the key', () => {
    const dir = tempDir();
    const file = join(dir, 'pos.db');
    const key = randomBytes(32).toString('hex');
    const db = openPosDatabase(file, key);
    setMeta(db, 'secret-note', 'Nimal kottu order 1234');
    db.pragma('wal_checkpoint(TRUNCATE)');
    db.close();

    expect(readFileSync(file).includes(Buffer.from('Nimal kottu'))).toBe(false);
    expect(readFileSync(file).subarray(0, 15).toString()).not.toBe('SQLite format 3');
    const plain = new Database(file);
    expect(() => plain.prepare('SELECT * FROM meta').all()).toThrow(/not a database/);
    plain.close();
    expect(() => openPosDatabase(file, randomBytes(32).toString('hex'))).toThrow(/not a database/);
    const again = openPosDatabase(file, key);
    expect(getMeta(again, 'secret-note')).toBe('Nimal kottu order 1234');
    again.close();
  });

  it('a copy taken to another PC is unreadable there (its DPAPI cannot unlock the key)', () => {
    const shop = tempDir();
    const keys = keyStore(shop, new FakeProtector(42));
    const db = openPosDatabase(join(shop, 'pos.db'), keys.databaseKey());
    setMeta(db, 'x', 'y');
    db.close();

    const thief = tempDir();
    copyFileSync(join(shop, 'pos.db'), join(thief, 'pos.db'));
    const thiefKeys = keyStore(shop, new FakeProtector(99)); // the key file, copied, but another PC's DPAPI
    expect(() => thiefKeys.databaseKey()).toThrow(/another PC/);
  });

  it('runs each migration once, survives a restart and refuses a wrong-length key', () => {
    const dir = tempDir();
    const file = join(dir, 'pos.db');
    const key = randomBytes(32).toString('hex');
    openPosDatabase(file, key).close();
    const db = openPosDatabase(file, key);
    expect(runMigrations(db, POS_MIGRATIONS)).toEqual([]);
    const rows = db.prepare('SELECT id FROM schema_migrations').all();
    expect(rows).toHaveLength(POS_MIGRATIONS.length);
    db.close();
    expect(() => openPosDatabase(file, 'short')).toThrow(/32 bytes/);
  });

  it('refuses to store keys when Windows data protection is unavailable', () => {
    const keys = keyStore(tempDir(), { isAvailable: () => false, encrypt: () => Buffer.alloc(0), decrypt: () => '' });
    expect(() => keys.databaseKey()).toThrow(/data protection/);
  });
});

import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MenuEntity } from '@dineflow/shared-types';
import { openPosDatabase } from '../db/database.js';
import { tempDir } from '../test-helpers.js';
import { MenuImageCache } from './menu-images.js';

const A = '0b7c6c4e-1f6e-4c39-9d2f-6a1d1c1b2a3f.jpg';
const B = '1c8d7d5f-2a7f-4d4a-8e3a-7b2e2d2c3b4a.png';
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function setUp() {
  const dir = tempDir();
  const db = openPosDatabase(join(dir, 'pos.db'), 'ab'.repeat(32));
  const put = (id: string, imagePath: string | null, archivedAt: string | null = null) =>
    db
      .prepare('INSERT INTO menu_row (entity, id, data) VALUES (?, ?, ?) ON CONFLICT(entity, id) DO UPDATE SET data = excluded.data')
      .run(MenuEntity.PRODUCT, id, JSON.stringify({ id, imagePath, archivedAt }));
  const calls: string[] = [];
  let online = true;
  const fakeFetch = (async (url: string) => {
    calls.push(url);
    if (!online) throw new TypeError('fetch failed');
    return new Response(new Uint8Array(JPG), { status: 200 });
  }) as unknown as typeof fetch;
  const cache = new MenuImageCache(join(dir, 'menu-images'), fakeFetch);
  return { db, put, cache, calls, setOnline: (v: boolean) => (online = v) };
}

describe('Menu photos kept on the till', () => {
  it('downloads each photo once and serves it with no network', async () => {
    const { db, put, cache, calls, setOnline } = setUp();
    put('p1', `/menu-images/t1/${A}`);
    put('p2', null);
    await cache.sync(db, 'https://api.example.com');
    expect(calls).toEqual([`https://api.example.com/menu-images/t1/${A}`]);
    setOnline(false);
    await cache.sync(db, 'https://api.example.com');
    expect(calls).toHaveLength(1);
    expect(cache.read(A)).toEqual({ body: JPG, contentType: 'image/jpeg' });
    db.close();
  });

  it('tries a failed photo again next time', async () => {
    const { db, put, cache, calls, setOnline } = setUp();
    put('p1', `/menu-images/t1/${A}`);
    setOnline(false);
    await cache.sync(db, 'https://api.example.com');
    expect(cache.read(A)).toBeNull();
    setOnline(true);
    await cache.sync(db, 'https://api.example.com');
    expect(calls).toHaveLength(2);
    expect(cache.read(A)).not.toBeNull();
    db.close();
  });

  it('deletes photos that were replaced, removed or belong to archived items', async () => {
    const { db, put, cache } = setUp();
    put('p1', `/menu-images/t1/${A}`);
    put('p2', `/menu-images/t1/${B}`);
    await cache.sync(db, 'https://api.example.com');
    expect(readdirSync(cache.dir).sort()).toEqual([A, B].sort());
    put('p1', null);
    put('p2', `/menu-images/t1/${B}`, '2026-12-01T00:00:00.000Z');
    await cache.sync(db, 'https://api.example.com');
    expect(readdirSync(cache.dir)).toEqual([]);
    db.close();
  });

  it('never reads outside the photo folder or odd names', () => {
    const { db, cache } = setUp();
    writeFileSync(join(cache.dir, '..', 'secret.jpg'), 'x');
    expect(cache.read('../secret.jpg')).toBeNull();
    expect(cache.read('secret.jpg')).toBeNull();
    expect(cache.read(`${A}.part`)).toBeNull();
    expect(existsSync(join(cache.dir, A))).toBe(false);
    db.close();
  });
});

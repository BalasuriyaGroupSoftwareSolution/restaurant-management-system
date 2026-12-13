/**
 * Stage 5: the menu feed for tills (GET /sync/pull) against a real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { MenuChange, SyncPullResponse } from '@dineflow/shared-types';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { addBranch, as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Stage 5: menu feed for tills (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule]);
    owner = await makeUser(app, 'sync-owner@example.com');
    rival = await makeUser(app, 'sync-rival@example.com');
  });

  afterAll(async () => {
    await app?.close();
  });

  /** Pulls until hasMore is false, like the POS does. */
  async function pullAll(device: string, cursor?: string, limit = 500) {
    const changes: MenuChange[] = [];
    let pages = 0;
    let body: SyncPullResponse;
    do {
      const res = await request(app.getHttpServer())
        .get('/sync/pull')
        .query({ ...(cursor ? { cursor } : {}), limit })
        .set('Authorization', device)
        .expect(200);
      body = res.body;
      changes.push(...body.changes);
      cursor = body.cursor;
      pages++;
    } while (body.hasMore);
    return { changes, cursor: cursor!, pages, settings: body.settings };
  }

  const names = (changes: MenuChange[]) => changes.map((c) => `${c.entity}:${'name' in c.row ? c.row.name : c.row.productId}`);

  it('sends the whole menu once, then only what changed, scoped to the till', async () => {
    const server = app.getHttpServer();
    const t = await setUpTenant(app, owner, 'Feed Cafe', 'FC01');
    const branch2 = await addBranch(app, owner, t, 'FC02');
    const till = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T1');
    const till2 = await pairTerminal(app, owner, t.tenantId, branch2, 'T1');

    const cat = await request(server).post('/menu/categories').set(as(owner, t.tenantId)).send({ name: 'Rice' }).expect(201);
    const group = await request(server)
      .post('/menu/modifier-groups')
      .set(as(owner, t.tenantId))
      .send({ name: 'Extras', minSelect: 0, maxSelect: 1, modifiers: [{ name: 'Egg', priceMinor: 15000 }] })
      .expect(201);
    const base = { categoryId: cat.body.id, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE' };
    const ids: string[] = [];
    for (let i = 1; i <= 7; i++) {
      const p = await request(server)
        .post('/menu/products')
        .set(as(owner, t.tenantId))
        .send({ ...base, name: `Dish ${i}`, priceMinor: 100000 + i, ...(i === 1 ? { variants: [{ name: 'Large', priceMinor: 150000 }], modifierGroupIds: [group.body.id] } : {}) })
        .expect(201);
      ids.push(p.body.id);
    }
    await request(server).put(`/branches/${branch2}/products/${ids[1]}`).set(as(owner, t.tenantId)).send({ available: false }).expect(200);

    // Unauthenticated and bad cursors are refused.
    await request(server).get('/sync/pull').expect(401);
    await request(server).get('/sync/pull').query({ cursor: 'garbage' }).set('Authorization', till).expect(400);

    // First pull, in pages of 3: category, group, modifier, 7 products, 1 variant = 11 rows. Branch 2's price is not sent to till 1.
    const first = await pullAll(till, undefined, 3);
    expect(first.pages).toBe(4);
    expect(first.changes).toHaveLength(11);
    expect(new Set(names(first.changes)).size).toBe(11);
    expect(first.changes.some((c) => c.entity === 'branch_product')).toBe(false);
    expect(first.settings).toMatchObject({ currencyCode: 'LKR', countryCode: 'LK', timeZone: 'Asia/Colombo', taxPackVersion: 'lk-2026.12.1' });
    const dish1 = first.changes.find((c) => c.entity === 'product' && c.row.id === ids[0]);
    expect(dish1?.row).toMatchObject({ name: 'Dish 1', modifierGroupIds: [group.body.id], priceMinor: 100001 });

    // Till 2 gets its branch's setting.
    const second = await pullAll(till2);
    expect(second.changes.filter((c) => c.entity === 'branch_product')).toHaveLength(1);

    // Nothing changed: nothing sent.
    const idle = await pullAll(till, first.cursor);
    expect(idle.changes).toEqual([]);

    // A price change, an archive and a new link: only those rows come.
    await request(server).patch(`/menu/products/${ids[2]}`).set(as(owner, t.tenantId)).send({ priceMinor: 99900 }).expect(200);
    await request(server).delete(`/menu/products/${ids[3]}`).set(as(owner, t.tenantId)).expect(200);
    await request(server).patch(`/menu/products/${ids[4]}`).set(as(owner, t.tenantId)).send({ modifierGroupIds: [group.body.id] }).expect(200);
    await request(server).put(`/branches/${t.branchId}/products/${ids[5]}`).set(as(owner, t.tenantId)).send({ priceMinor: 1, available: true }).expect(200);
    const delta = await pullAll(till, idle.cursor);
    expect(names(delta.changes).sort()).toEqual(['branch_product:' + ids[5], 'product:Dish 3', 'product:Dish 4', 'product:Dish 5'].sort());
    const archived = delta.changes.find((c) => c.entity === 'product' && c.row.id === ids[3]);
    expect((archived?.row as { archivedAt: string | null }).archivedAt).not.toBeNull();
    const linked = delta.changes.find((c) => c.entity === 'product' && c.row.id === ids[4]);
    expect(linked?.row).toMatchObject({ modifierGroupIds: [group.body.id] });

    // Another tenant's till sees nothing of this.
    const rt = await setUpTenant(app, rival, 'Rival Feed', 'RF01');
    const rivalTill = await pairTerminal(app, rival, rt.tenantId, rt.branchId, 'T1');
    expect((await pullAll(rivalTill)).changes).toEqual([]);

    // A disabled till cannot pull.
    const terminals = await request(server).get('/terminals').set(as(owner, t.tenantId)).expect(200);
    const t2 = terminals.body.find((x: { branchId: string }) => x.branchId === branch2);
    await request(server).post(`/terminals/${t2.id}/disable`).set(as(owner, t.tenantId)).send({}).expect(200);
    await request(server).get('/sync/pull').set('Authorization', till2).expect(401);
  });

  it('never skips a change made by a slow transaction that commits late', async () => {
    const server = app.getHttpServer();
    const t = await setUpTenant(app, owner, 'Slow Cafe', 'SC01');
    const till = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T1');
    const cat = await request(server).post('/menu/categories').set(as(owner, t.tenantId)).send({ name: 'Tea' }).expect(201);
    const base = { categoryId: cat.body.id, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'CUP', priceMinor: 5000 };
    const a = await request(server).post('/menu/products').set(as(owner, t.tenantId)).send({ ...base, name: 'Slow tea' }).expect(201);
    const b = await request(server).post('/menu/products').set(as(owner, t.tenantId)).send({ ...base, name: 'Fast tea' }).expect(201);
    const start = await pullAll(till);
    expect(start.changes).toHaveLength(3);

    // A slow transaction changes A and stays open...
    const slow = app.get(DataSource).createQueryRunner();
    await slow.connect();
    await slow.startTransaction();
    await slow.query(`UPDATE product SET "priceMinor" = 7000 WHERE id = $1`, [a.body.id]);
    // ...while B changes and commits, and the till pulls.
    await request(server).patch(`/menu/products/${b.body.id}`).set(as(owner, t.tenantId)).send({ priceMinor: 6000 }).expect(200);
    const during = await pullAll(till, start.cursor);
    // B is held back: sending it now would move the cursor past A's transaction.
    expect(during.changes).toEqual([]);

    await slow.commitTransaction();
    await slow.release();
    const after = await pullAll(till, during.cursor);
    expect(names(after.changes).sort()).toEqual(['product:Fast tea', 'product:Slow tea']);
    const prices = Object.fromEntries(after.changes.map((c) => [c.row.id, (c.row as { priceMinor: number }).priceMinor]));
    expect(prices[a.body.id]).toBe(7000);
    expect(prices[b.body.id]).toBe(6000);
  });

  it('limits each till on its own, so one busy till never blocks another', async () => {
    const server = app.getHttpServer();
    const t = await setUpTenant(app, owner, 'Busy Cafe', 'BC01');
    const busy = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T1');
    const quiet = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T2');
    let limited = 0;
    for (let i = 0; i < 125; i++) {
      const res = await request(server).get('/sync/state').set('Authorization', busy);
      if (res.status === 429) limited++;
      else expect(res.status).toBe(200);
    }
    expect(limited).toBeGreaterThan(0);
    await request(server).get('/sync/state').set('Authorization', quiet).expect(200);
  });
});

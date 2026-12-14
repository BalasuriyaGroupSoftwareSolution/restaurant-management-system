/**
 * Advanced stock: batches with expiry (first-expiring-first-used, write-off
 * as waste), recipe versions with cost then and now, ingredient swaps used
 * by sales when a branch runs out. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
import { StockAdvancedModule } from '../src/stock-advanced/stock-advanced.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';
import { paidSale, pushEvents } from './sale-helper.js';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const d = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

runE2e('Advanced stock (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let rivalTenant: string;
  let till: string;
  let curry: string;
  let milk: string;
  let coconut: string;
  let chicken: string;
  const api = () => request(app.getHttpServer());
  const level = async (item: string) => ((await api().get(`/branches/${branchId}/stock`).set(as(owner, tenantId)).expect(200)).body as { stockItemId: string; quantity: number }[]).find((s) => s.stockItemId === item)?.quantity ?? 0;

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, BackOfficeModule, StockAdvancedModule]);
    owner = await makeUser(app, 'sa-owner@example.com');
    rival = await makeUser(app, 'sa-rival@example.com');
    const t = await setUpTenant(app, owner, 'Batch Cafe', 'BC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    rivalTenant = (await setUpTenant(app, rival, 'Rival Batch', 'RB1')).tenantId;
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    curry = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Chicken curry', priceMinor: 150000 }).expect(201)).body.id;
    milk = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Coconut milk', unitCode: 'L', unitCostMinor: 40000 }).expect(201)).body.id;
    coconut = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Milk powder', unitCode: 'KG', unitCostMinor: 200000 }).expect(201)).body.id;
    chicken = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Chicken', unitCode: 'KG', unitCostMinor: 120000 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('batches: expiry state, first-expiring-first-used, write-off as waste', async () => {
    await api().get(`/branches/${branchId}/stock-batches`).set(as(owner, tenantId)).expect(403);
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'inventory.advanced', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    const recv = (batchNo: string, expiresOn: string, quantity: number) => api().post(`/branches/${branchId}/stock-batches`).set(as(owner, tenantId)).send({ stockItemId: chicken, batchNo, expiresOn, quantity });
    const old = (await recv('A1', d(-1), 2).expect(201)).body.id;
    await recv('B1', d(3), 3).expect(201);
    await recv('C1', d(40), 5).expect(201);
    await recv('C1', d(40), 1).expect(409);
    expect(await level(chicken)).toBe(10);
    // Use 4 kg by hand: the oldest batch goes first, so A1 (2) and 2 of B1 are gone.
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: chicken, type: 'ADJUST', quantity: -4, reason: 'used' }).expect(201);
    let r = (await api().get(`/branches/${branchId}/stock-batches`).set(as(owner, tenantId)).expect(200)).body;
    const by = (no: string) => r.batches.find((b: { batchNo: string }) => b.batchNo === no);
    expect(by('A1')).toMatchObject({ onHand: 0, state: 'USED' });
    expect(by('B1')).toMatchObject({ onHand: 1, state: 'EXPIRING', valueMinor: 120000 });
    expect(by('C1')).toMatchObject({ onHand: 5, state: 'OK' });
    expect(r.expiringValueMinor).toBe(120000);

    // A batch that is past its date and still on the shelf.
    const late = (await api().post(`/branches/${branchId}/stock-batches`).set(as(owner, tenantId)).send({ stockItemId: milk, batchNo: 'M1', expiresOn: d(-2), quantity: 3 }).expect(201)).body.id;
    r = (await api().get(`/branches/${branchId}/stock-batches`).set(as(owner, tenantId)).expect(200)).body;
    expect(r.batches[0]).toMatchObject({ batchNo: 'M1', state: 'EXPIRED', onHand: 3 });
    expect(r.expiredValueMinor).toBe(120000);
    expect((await api().post(`/stock-batches/${late}/write-off`).set(as(owner, tenantId)).expect(200)).body).toEqual({ writtenOff: 3 });
    await api().post(`/stock-batches/${late}/write-off`).set(as(owner, tenantId)).expect(404);
    expect(await level(milk)).toBe(0);
    const moves = (await api().get(`/branches/${branchId}/stock-movements?from=${d(-1)}&to=${d(1)}`).set(as(owner, tenantId)).expect(200)).body as { type: string; reason: string }[];
    expect(moves.some((m) => m.type === 'WASTE' && m.reason.startsWith('Expired: batch M1'))).toBe(true);
    // Nothing to write off on a used batch, and other restaurants cannot touch it.
    expect((await api().post(`/stock-batches/${old}/write-off`).set(as(owner, tenantId)).expect(200)).body).toEqual({ writtenOff: 0 });
    await api().post(`/stock-batches/${late}/write-off`).set(as(rival, rivalTenant)).expect(403);
    await api().get(`/branches/${branchId}/stock-batches`).set(as(rival, rivalTenant)).expect(403);
  });

  it('recipe versions keep each saved recipe and its cost then and now', async () => {
    await api().put(`/menu/products/${curry}/recipe`).set(as(owner, tenantId)).send({ lines: [{ stockItemId: chicken, quantity: 0.25 }, { stockItemId: milk, quantity: 0.1 }] }).expect(200);
    await api().patch(`/stock-items/${chicken}`).set(as(owner, tenantId)).send({ unitCostMinor: 160000 }).expect(200);
    await api().put(`/menu/products/${curry}/recipe`).set(as(owner, tenantId)).send({ lines: [{ stockItemId: chicken, quantity: 0.2 }, { stockItemId: milk, quantity: 0.1 }] }).expect(200);
    const v = (await api().get(`/menu/products/${curry}/recipe-versions`).set(as(owner, tenantId)).expect(200)).body;
    expect(v.map((x: { version: number }) => x.version)).toEqual([2, 1]);
    // v1: 0.25 x 1200 + 0.1 x 400 = 340 then; at today's chicken price 0.25 x 1600 + 40 = 440.
    expect(v[1]).toMatchObject({ costThenMinor: 34000, costNowMinor: 44000 });
    expect(v[0]).toMatchObject({ costThenMinor: 36000, costNowMinor: 36000 });
    await api().get(`/menu/products/${curry}/recipe-versions`).set(as(rival, rivalTenant)).expect(403);
  });

  it('ingredient swaps: a sale uses the substitute for what the branch lacks', async () => {
    await api().post('/stock-substitutions').set(as(owner, tenantId)).send({ stockItemId: milk, substituteId: milk, ratio: 1 }).expect(400);
    const swap = (await api().post('/stock-substitutions').set(as(owner, tenantId)).send({ stockItemId: milk, substituteId: coconut, ratio: 0.25, note: 'Powder, 250 g a litre' }).expect(201)).body.id;
    await api().post('/stock-substitutions').set(as(owner, tenantId)).send({ stockItemId: coconut, substituteId: milk, ratio: 4 }).expect(409);
    expect((await api().get('/stock-substitutions').set(as(owner, tenantId)).expect(200)).body).toEqual([expect.objectContaining({ id: swap, ratio: 0.25, item: 'Coconut milk (L)' })]);
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: milk, type: 'RECEIVE', quantity: 0.2 }).expect(201);
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: coconut, type: 'RECEIVE', quantity: 1 }).expect(201);
    // 4 plates need 0.4 L milk; there is 0.2 L, so 0.2 L comes as 0.05 kg powder.
    const at = `${today}T06:30:00.000Z`;
    await api().post('/sync/push').set('Authorization', till).send({ events: pushEvents([paidSale(1, [{ productId: curry, name: 'Chicken curry', quantity: 4, unitPriceMinor: 150000 }], at)], 'sa') }).expect(200);
    expect(await level(milk)).toBe(0);
    expect(await level(coconut)).toBe(0.95);
    await api().delete(`/stock-substitutions/${swap}`).set(as(owner, tenantId)).expect(204);
    expect((await api().get('/stock-substitutions').set(as(owner, tenantId)).expect(200)).body).toEqual([]);
  });
});

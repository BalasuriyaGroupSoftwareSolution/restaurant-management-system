/**
 * Phase 3: dish cost and margin, food cost over a period (theoretical and
 * actual), the waste report and transfers between branches. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { orderTaxInput, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
import { StockInsightModule } from '../src/stock-insight/stock-insight.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { addBranch, as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

const DAY = '2026-12-04';

runE2e('Stock insight (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let accountant: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let second: string;
  let rivalTenant: string;
  let till: string;
  let curry: string;
  let rice: string;
  let chicken: string;
  const today = new Date().toISOString().slice(0, 10);
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, BackOfficeModule, StockInsightModule]);
    owner = await makeUser(app, 'si-owner@example.com');
    accountant = await makeUser(app, 'si-accountant@example.com');
    rival = await makeUser(app, 'si-rival@example.com');
    const t = await setUpTenant(app, owner, 'Insight Cafe', 'IN1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    second = await addBranch(app, owner, t, 'IN2');
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    for (const key of ['recipes.costing', 'waste.analytics', 'inventory.advanced']) {
      await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, key, { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    }
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Anoma', role: 'ACCOUNTANT', userEmail: accountant.email }).expect(201);
    rivalTenant = (await setUpTenant(app, rival, 'Rival Insight', 'RI1')).tenantId;
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    curry = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Chicken curry', priceMinor: 150000 }).expect(201)).body.id;
    rice = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Rice', unitCode: 'KG', unitCostMinor: 30000 }).expect(201)).body.id;
    chicken = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Chicken', unitCode: 'KG', unitCostMinor: 120000 }).expect(201)).body.id;
    // 0.2 kg rice (60.00) + 0.25 kg chicken (300.00) = 360.00 a plate.
    await api().put(`/menu/products/${curry}/recipe`).set(as(owner, tenantId)).send({ lines: [{ stockItemId: rice, quantity: 0.2 }, { stockItemId: chicken, quantity: 0.25 }] }).expect(200);
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: rice, type: 'RECEIVE', quantity: 10 }).expect(201);
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: chicken, type: 'RECEIVE', quantity: 5 }).expect(201);
  });

  afterAll(async () => {
    await app?.close();
  });

  function sale(n: number, quantity: number): PosOrder {
    const id = `01938a70-0000-7000-8000-${String(n).padStart(12, '0')}`;
    const at = `${DAY}T06:30:00.000Z`;
    const base: PosOrder = {
      id,
      receiptNo: `T1-${String(n).padStart(6, '0')}`,
      status: 'PAID',
      channel: 'TAKEAWAY',
      tableLabel: null,
      guests: null,
      customerName: null,
      customerPhone: null,
      deliveryAddress: null,
      note: null,
      orderDiscount: null,
      netMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
      discountMinor: 0,
      taxBreakdown: [],
      packVersion: SRI_LANKA_PACK.version,
      businessDate: DAY,
      openedBy: 'staff0000001',
      openedAt: at,
      updatedAt: at,
      version: 1,
      voidReason: null,
      payments: [],
      paidAt: at,
      shiftId: null,
      kitchenTickets: [],
      lines: [
        {
          id: `${id.slice(0, -3)}L00`,
          position: 1,
          productId: curry,
          variantId: null,
          name: 'Chicken curry',
          variantName: null,
          modifiers: [],
          quantity,
          unitPriceMinor: 150000,
          priceMode: 'INCLUSIVE',
          taxCategory: 'STANDARD',
          unitCode: 'PLATE',
          kitchenStation: null,
          note: null,
          lineDiscountMinor: 0,
          taxMinor: 0,
          totalMinor: 0,
          sentAt: null,
          voidedAt: null,
          voidReason: null,
        },
      ],
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    const line = r.lines[0]!;
    return {
      ...base,
      lines: base.lines.map((l) => ({ ...l, taxMinor: line.taxMinor, totalMinor: line.totalMinor })),
      netMinor: r.netMinor,
      taxMinor: r.taxMinor,
      totalMinor: r.totalMinor,
      payments: [{ id: `${id.slice(0, -3)}P00`, method: 'CASH', status: 'APPROVED', amountMinor: r.totalMinor, tenderedMinor: null, changeMinor: 0, reference: null, cardLast4: null, takenBy: 'staff0000001', takenAt: at, shiftId: 'shift', refundOf: null }],
    };
  }

  it('dish costs: cost of a plate, margin and food cost percentage', async () => {
    const rows = (await api().get('/reports/dish-costs').set(as(accountant, tenantId)).expect(200)).body;
    expect(rows).toEqual([expect.objectContaining({ name: 'Chicken curry', priceMinor: 150000, costMinor: 36000, marginMinor: 114000, foodCostBp: 2400, missingCosts: [] })]);
  });

  it('food cost: what the recipes say against what stock used', async () => {
    const order = sale(1, 4);
    const events: SyncPushEvent[] = [{ idempotencyKey: `si-${process.pid}-1`, type: 'order.updated', aggregateId: order.id, payload: order, createdAt: order.updatedAt }];
    await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);
    const net = order.netMinor;
    const r = (await api().get(`/reports/food-cost?from=${DAY}&to=${DAY}`).set(as(owner, tenantId)).expect(200)).body;
    expect(r).toMatchObject({ netSalesMinor: net, theoreticalCostMinor: 4 * 36000, theoreticalBp: Math.round((4 * 36000 * 10000) / net) });
    expect(r.dishes).toEqual([expect.objectContaining({ name: 'Chicken curry', quantity: 4, costMinor: 144000 })]);
    // Stock taken by the sale is dated when it was paid.
    expect(r.usage).toMatchObject({ saleMinor: 144000, wasteMinor: 0 });
    expect(r.actualCostMinor).toBe(144000);
  });

  it('waste: by item, reason and day, at cost', async () => {
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: chicken, type: 'WASTE', quantity: 0.5, reason: 'Spoiled' }).expect(201);
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: rice, type: 'WASTE', quantity: 1, reason: ' spoiled ' }).expect(201);
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: chicken, type: 'WASTE', quantity: 0.25, reason: 'Dropped' }).expect(201);
    const w = (await api().get(`/reports/waste?from=${today}&to=${today}&branchId=${branchId}`).set(as(accountant, tenantId)).expect(200)).body;
    expect(w).toMatchObject({ totalMinor: 60000 + 30000 + 30000, times: 3 });
    expect(w.byItem).toEqual([expect.objectContaining({ name: 'Chicken', quantity: 0.75, valueMinor: 90000, times: 2 }), expect.objectContaining({ name: 'Rice', valueMinor: 30000 })]);
    expect(w.byReason).toEqual([{ reason: 'spoiled', valueMinor: 90000, times: 2 }, { reason: 'dropped', valueMinor: 30000, times: 1 }]);
    const fc = (await api().get(`/reports/food-cost?from=${today}&to=${today}`).set(as(owner, tenantId)).expect(200)).body;
    expect(fc.usage.wasteMinor).toBe(120000);
  });

  it('transfers move stock between branches, all lines or none', async () => {
    const level = async (b: string, item: string) => ((await api().get(`/branches/${b}/stock`).set(as(owner, tenantId)).expect(200)).body as { stockItemId: string; quantity: number }[]).find((s) => s.stockItemId === item)?.quantity ?? 0;
    const riceBefore = await level(branchId, rice);
    // Not enough chicken: nothing moves, not even the rice.
    await api().post('/stock-transfers').set(as(owner, tenantId)).send({ fromBranchId: branchId, toBranchId: second, lines: [{ stockItemId: rice, quantity: 2 }, { stockItemId: chicken, quantity: 100 }] }).expect(409);
    expect(await level(branchId, rice)).toBe(riceBefore);
    await api().post('/stock-transfers').set(as(owner, tenantId)).send({ fromBranchId: branchId, toBranchId: branchId, lines: [{ stockItemId: rice, quantity: 1 }] }).expect(400);
    const t = (await api().post('/stock-transfers').set(as(owner, tenantId)).send({ fromBranchId: branchId, toBranchId: second, lines: [{ stockItemId: rice, quantity: 2 }], note: 'Weekend rush' }).expect(201)).body;
    expect(t).toMatchObject({ number: 'TR-00001', valueMinor: 60000, lines: [{ name: 'Rice', quantity: 2 }] });
    expect(await level(branchId, rice)).toBeCloseTo(riceBefore - 2, 3);
    expect(await level(second, rice)).toBe(2);
    expect((await api().get('/stock-transfers').set(as(accountant, tenantId)).expect(200)).body).toHaveLength(1);
    await api().post('/stock-transfers').set(as(accountant, tenantId)).send({ fromBranchId: branchId, toBranchId: second, lines: [{ stockItemId: rice, quantity: 1 }] }).expect(403);
    await app.get(EntitlementsService).changeTenantFeature(rival.id, rivalTenant, 'inventory.advanced', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    await api().get('/stock-transfers').set(as(rival, rivalTenant)).expect(200).expect([]);
    await api().post('/stock-transfers').set(as(rival, rivalTenant)).send({ fromBranchId: branchId, toBranchId: second, lines: [{ stockItemId: rice, quantity: 1 }] }).expect(404);
  });

  it('each report needs its module', async () => {
    const ent = app.get(EntitlementsService);
    await ent.changeTenantFeature(owner.id, tenantId, 'waste.analytics', { status: 'SUSPENDED', source: 'GRANT', note: 'e2e' });
    await api().get(`/reports/waste?from=${today}&to=${today}`).set(as(owner, tenantId)).expect(403);
    await api().get('/reports/dish-costs').set(as(owner, tenantId)).expect(200);
    await ent.changeTenantFeature(owner.id, tenantId, 'waste.analytics', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
  });
});

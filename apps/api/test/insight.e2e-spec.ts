/**
 * Phase 6: comparing periods, branches and regions, product mix, staff,
 * menu engineering, forecasts (every point says ACTUAL or FORECAST) and
 * guest feedback. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
import { StockInsightModule } from '../src/stock-insight/stock-insight.module.js';
import { InsightModule } from '../src/insight/insight.module.js';
import { FeedbackModule } from '../src/feedback/feedback.module.js';
import { TenantEntity } from '../src/tenancy/entities/tenant.entity.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { addBranch, as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const d = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

runE2e('Insight (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let accountant: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let second: string;
  let rivalTenant: string;
  let till: string;
  let till2: string;
  let curry: string;
  let slug: string;
  const api = () => request(app.getHttpServer());
  const grant = (t: string, by: UserEntity, key: string, status = 'ACTIVE') => app.get(EntitlementsService).changeTenantFeature(by.id, t, key, { status: status as 'ACTIVE', source: 'GRANT', note: 'e2e' });

  function sale(n: number, quantity: number, date: string, status: PosOrder['status'] = 'PAID', tillCode = 'T1'): PosOrder {
    const id = `01938a71-0000-7000-8000-${String(n).padStart(12, '0')}`;
    const at = `${date}T06:30:00.000Z`;
    const base: PosOrder = {
      id,
      receiptNo: `${tillCode}-${String(n).padStart(6, '0')}`,
      status,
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
      businessDate: date,
      openedBy: 'staff0000001',
      openedAt: at,
      updatedAt: at,
      version: 1,
      voidReason: status === 'VOIDED' ? 'Guest left' : null,
      payments: [],
      paidAt: status === 'PAID' ? at : null,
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
      payments: status === 'PAID' ? [{ id: `${id.slice(0, -3)}P00`, method: 'CASH', status: 'APPROVED', amountMinor: r.totalMinor, tenderedMinor: null, changeMinor: 0, reference: null, cardLast4: null, takenBy: 'staff0000001', takenAt: at, shiftId: 'shift', refundOf: null }] : [],
    };
  }
  async function push(auth: string, order: PosOrder) {
    const events: SyncPushEvent[] = [{ idempotencyKey: `in-${process.pid}-${order.id}`, type: 'order.updated', aggregateId: order.id, payload: order, createdAt: order.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', auth).send({ events }).expect(200);
    expect(res.body.results[0]).toMatchObject({ status: 'APPLIED' });
  }

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, BackOfficeModule, StockInsightModule, InsightModule, FeedbackModule]);
    owner = await makeUser(app, 'ins-owner@example.com');
    accountant = await makeUser(app, 'ins-accountant@example.com');
    rival = await makeUser(app, 'ins-rival@example.com');
    const t = await setUpTenant(app, owner, 'Insight House', 'IH1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    slug = (await app.get(DataSource).getRepository(TenantEntity).findOneByOrFail({ id: tenantId })).slug;
    second = await addBranch(app, owner, t, 'IH2');
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    till2 = await pairTerminal(app, owner, tenantId, second, 'T2');
    for (const key of ['analytics.advanced', 'analytics.forecasting', 'menu_engineering.basic', 'multi_branch.regions', 'feedback.basic', 'recipes.costing']) await grant(tenantId, owner, key);
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Anoma', role: 'ACCOUNTANT', userEmail: accountant.email }).expect(201);
    rivalTenant = (await setUpTenant(app, rival, 'Rival House', 'RH1')).tenantId;
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    curry = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Chicken curry', priceMinor: 150000 }).expect(201)).body.id;
    const rice = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Rice', unitCode: 'KG', unitCostMinor: 30000 }).expect(201)).body.id;
    await api().put(`/menu/products/${curry}/recipe`).set(as(owner, tenantId)).send({ lines: [{ stockItemId: rice, quantity: 0.2 }] }).expect(200);
    // This week: 2 plates at the first branch, 1 at the second, one voided order. A week earlier: 1 plate.
    await push(till, sale(1, 2, d(-3)));
    await push(till2, sale(2, 1, d(-3), 'PAID', 'T2'));
    await push(till, sale(3, 1, d(-10)));
    await push(till, sale(4, 1, d(-3), 'VOIDED'));
  });

  afterAll(async () => {
    await app?.close();
  });

  it('compares this period with the one before, by branch and region', async () => {
    const region = (await api().post('/regions').set(as(owner, tenantId)).send({ name: 'Colombo' }).expect(201)).body.id;
    await api().post('/regions').set(as(owner, tenantId)).send({ name: 'Colombo' }).expect(409);
    await api().put(`/regions/branches/${branchId}`).set(as(owner, tenantId)).send({ regionId: region }).expect(200);
    await api().post('/regions').set(as(accountant, tenantId)).send({ name: 'South' }).expect(403);
    await api().put(`/regions/branches/${branchId}`).set(as(rival, rivalTenant)).send({ regionId: null }).expect(403);

    const r = (await api().get(`/analytics/compare?from=${d(-6)}&to=${today}`).set(as(accountant, tenantId)).expect(200)).body;
    expect(r).toMatchObject({ previousFrom: d(-13), previousTo: d(-7) });
    expect(r.total).toMatchObject({ orders: 2, salesMinor: 450000, voidedOrders: 1, previous: { orders: 1, salesMinor: 150000 }, change: { salesBp: 20000, ordersBp: 10000 } });
    expect(r.byBranch).toEqual([expect.objectContaining({ branchId, salesMinor: 300000, shareBp: 6667, regionId: region, change: expect.objectContaining({ salesBp: 10000 }) }), expect.objectContaining({ branchId: second, salesMinor: 150000, change: expect.objectContaining({ salesBp: null }) })]);
    expect(r.byRegion).toEqual([expect.objectContaining({ name: 'Colombo', branches: 1, salesMinor: 300000 })]);
    expect(r.byDay).toHaveLength(7);
    expect(r.byDay[3]).toEqual({ date: d(-3), salesMinor: 450000, previousDate: d(-10), previousSalesMinor: 150000 });
    await api().get(`/analytics/compare?from=${today}&to=${d(-1)}`).set(as(owner, tenantId)).expect(400);
  });

  it('product mix, staff and menu engineering', async () => {
    const p = (await api().get(`/analytics/products?from=${d(-6)}&to=${today}`).set(as(owner, tenantId)).expect(200)).body;
    expect(p.products).toEqual([expect.objectContaining({ name: 'Chicken curry', category: 'Mains', quantity: 3, attachBp: 10000, previousQuantity: 1, quantityChangeBp: 20000 })]);
    expect(p.byCategory).toEqual([expect.objectContaining({ category: 'Mains', shareBp: 10000 })]);
    const s = (await api().get(`/analytics/staff?from=${d(-6)}&to=${today}&branchId=${branchId}`).set(as(owner, tenantId)).expect(200)).body;
    expect(s.staff).toEqual([expect.objectContaining({ staffMemberId: 'staff0000001', orders: 1, salesMinor: 300000, voidedOrders: 1 })]);
    const m = (await api().get(`/analytics/menu-engineering?from=${d(-6)}&to=${today}`).set(as(owner, tenantId)).expect(200)).body;
    expect(m.items).toEqual([expect.objectContaining({ name: 'Chicken curry', quantity: 3, costMinor: 6000, group: 'STAR' })]);
  });

  it('forecasts say which points are actual and which are forecast', async () => {
    const f = (await api().get(`/analytics/forecast/sales?branchId=${branchId}&days=7`).set(as(owner, tenantId)).expect(200)).body;
    expect(f).toMatchObject({ label: 'ESTIMATE', basedOnDays: 2, reliable: false });
    expect(f.points.filter((x: { kind: string }) => x.kind === 'ACTUAL')).toHaveLength(28);
    const ahead = f.points.filter((x: { kind: string }) => x.kind === 'FORECAST');
    expect(ahead).toHaveLength(7);
    // Same weekday as the sales: 1 plate two weeks ago (weight 7) and 2 plates last week (weight 8), out of weights 1 to 8.
    expect(ahead.find((x: { date: string }) => x.date === d(4))).toMatchObject({ salesMinor: Math.round((150000 * 7 + 300000 * 8) / 36) });
    expect(ahead.find((x: { date: string }) => x.date === d(1))).toMatchObject({ salesMinor: 0 });
    const items = (await api().get(`/analytics/forecast/items?branchId=${branchId}`).set(as(owner, tenantId)).expect(200)).body;
    expect(items.items).toEqual([expect.objectContaining({ name: 'Chicken curry', kind: 'FORECAST', quantity: 1 })]);
  });

  it('every report needs its module', async () => {
    await grant(tenantId, owner, 'analytics.forecasting', 'SUSPENDED');
    await api().get(`/analytics/forecast/sales`).set(as(owner, tenantId)).expect(403);
    await api().get(`/analytics/products?from=${today}&to=${today}`).set(as(owner, tenantId)).expect(200);
    await grant(tenantId, owner, 'analytics.forecasting');
    // Another restaurant sees only its own (empty) figures.
    const other = (await api().get(`/analytics/compare?from=${d(-6)}&to=${today}`).set(as(rival, rivalTenant)).expect(200)).body;
    expect(other.total).toMatchObject({ orders: 0, salesMinor: 0 });
    await api().get(`/analytics/compare?from=${d(-6)}&to=${today}&branchId=${branchId}`).set(as(rival, rivalTenant)).expect(404);
  });

  it('guests leave feedback; managers follow up complaints', async () => {
    const base = `/public/feedback/${slug}/IH1`;
    expect((await api().get(base).expect(200)).body).toEqual({ restaurant: 'Insight House', branch: expect.any(String) });
    await api().post(base).send({ rating: 2, topic: 'FOOD', comment: 'Curry was  cold', guestName: 'Nuwan', guestPhone: '0771234567', mayContact: true, receiptNo: 'T-000001' }).expect(201);
    await api().post(base).send({ rating: 4, receiptNo: 'T-000001' }).expect(409);
    await api().post(base).send({ rating: 5, topic: 'SERVICE' }).expect(201);
    await api().post(base).send({ rating: 1, website: 'http://spam' }).expect(201);
    await api().post(base).send({ rating: 3, mayContact: true }).expect(400);

    const list = async () => (await api().get(`/branches/${branchId}/feedback?from=${today}&to=${today}`).set(as(accountant, tenantId)).expect(200)).body;
    const l = await list();
    expect(l).toMatchObject({ formPath: `feedback/${slug}/ih1`, count: 2, averageRating: 3.5, openComplaints: 1 });
    const bad = l.items.find((x: { rating: number }) => x.rating === 2);
    expect(bad).toMatchObject({ comment: 'Curry was cold', guestPhone: '0771234567', status: 'NEW', topic: 'FOOD' });

    await api().patch(`/feedback/${bad.id}`).set(as(owner, tenantId)).send({ status: 'RESOLVED' }).expect(400);
    await api().patch(`/feedback/${bad.id}`).set(as(accountant, tenantId)).send({ status: 'IN_PROGRESS' }).expect(403);
    await grant(rivalTenant, rival, 'feedback.basic');
    await api().patch(`/feedback/${bad.id}`).set(as(rival, rivalTenant)).send({ status: 'RESOLVED', followUp: 'x' }).expect(404);
    await api().patch(`/feedback/${bad.id}`).set(as(owner, tenantId)).send({ status: 'RESOLVED', followUp: 'Called Nuwan, next meal free' }).expect(200);
    const after = await list();
    expect(after.openComplaints).toBe(0);
    expect(after.items.find((x: { id: string }) => x.id === bad.id)).toMatchObject({ status: 'RESOLVED', followUp: 'Called Nuwan, next meal free', resolvedBy: expect.any(String) });

    await grant(tenantId, owner, 'feedback.basic', 'SUSPENDED');
    await api().get(base).expect(404);
    await grant(tenantId, owner, 'feedback.basic');
  });
});

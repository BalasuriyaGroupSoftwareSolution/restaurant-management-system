/**
 * Promotion performance, table turnover, when stock runs out and customers
 * who stopped coming (reports and assistant tools). Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { OrderPromotions } from '@dineflow/shared-types';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
import { InsightModule } from '../src/insight/insight.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import { CustomerIntelligenceService } from '../src/customers/customer-intelligence.service.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';
import { paidSale, pushEvents } from './sale-helper.js';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const d = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const promo = (id: string, name: string, discountMinor: number): OrderPromotions => ({
  applied: [{ promotionId: id, version: 1, name, type: 'PERCENT', discountMinor, orderDiscountMinor: discountMinor, freeUnits: 0, times: 1, couponCode: null, lines: [] }],
  skipped: [],
  orderDiscountMinor: discountMinor,
  totalDiscountMinor: discountMinor,
  date: today,
  time: '12:00',
  weekday: 1,
  couponCodes: [],
  excluded: [],
  paused: null,
});

runE2e('Operations reports (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let rivalTenant: string;
  let till: string;
  let rice: string;
  let product: string;
  const api = () => request(app.getHttpServer());
  const grant = (key: string) => app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, key, { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
  const line = (quantity: number) => [{ productId: product, name: 'Rice and curry', quantity, unitPriceMinor: 100000 }];

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, BackOfficeModule, InsightModule, CustomersModule]);
    owner = await makeUser(app, 'io-owner@example.com');
    rival = await makeUser(app, 'io-rival@example.com');
    const t = await setUpTenant(app, owner, 'Ops Cafe', 'OC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    rivalTenant = (await setUpTenant(app, rival, 'Rival Ops', 'RO1')).tenantId;
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    product = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Rice and curry', priceMinor: 100000 }).expect(201)).body.id;
    rice = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Rice', unitCode: 'KG', unitCostMinor: 30000, reorderLevel: 20 }).expect(201)).body.id;
    await api().put(`/menu/products/${product}/recipe`).set(as(owner, tenantId)).send({ lines: [{ stockItemId: rice, quantity: 0.5 }] }).expect(200);
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: rice, type: 'RECEIVE', quantity: 30 }).expect(201);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('every new report needs its module and stays inside the restaurant', async () => {
    await api().get(`/analytics/forecast/stock?branchId=${branchId}`).set(as(owner, tenantId)).expect(403);
    for (const k of ['analytics.forecasting', 'crm.advanced']) await grant(k);
    // Another restaurant's branch is not found from here.
    await api().get(`/analytics/tables?from=${d(-6)}&to=${today}&branchId=${branchId}`).set(as(rival, rivalTenant)).expect(404);
    await api().get(`/analytics/forecast/stock?branchId=${branchId}`).set(as(rival, rivalTenant)).expect(403);
    await api().get('/analytics/forecast/stock').set(as(owner, tenantId)).expect(400);
  });

  it('promotions, tables and stock run-out from the orders', async () => {
    const at = (day: string, hh: string) => `${day}T${hh}:00:00.000Z`;
    const orders = [
      // Two bills with "Lunch 10%", one with no promotion; one last week with it.
      paidSale(1, line(2), at(d(-1), '06'), { channel: 'DINE_IN', tableLabel: 'T1', guests: 2, openedAt: at(d(-1), '05'), promotions: promo('p1', 'Lunch 10%', 20000) }),
      paidSale(2, line(4), at(d(-1), '07'), { channel: 'DINE_IN', tableLabel: 'T1', guests: 4, openedAt: `${d(-1)}T06:30:00.000Z`, promotions: promo('p1', 'Lunch 10%', 40000) }),
      paidSale(3, line(1), at(d(-1), '08'), { channel: 'DINE_IN', tableLabel: 'T2', guests: 1, openedAt: `${d(-1)}T07:40:00.000Z` }),
      paidSale(4, line(1), at(d(-10), '08'), { promotions: promo('p2', 'Old deal', 10000) }),
    ];
    await api().post('/sync/push').set('Authorization', till).send({ events: pushEvents(orders, 'io') }).expect(200);

    const p = (await api().get(`/analytics/promotions?from=${d(-6)}&to=${today}`).set(as(owner, tenantId)).expect(200)).body;
    expect(p.label).toBe('ACTUAL');
    expect(p.promotions).toEqual([expect.objectContaining({ promotionId: 'p1', name: 'Lunch 10%', orders: 2, discountMinor: 60000, averageOrderMinor: Math.round((orders[0]!.totalMinor + orders[1]!.totalMinor) / 2) })]);
    expect(p.averageOrderWithoutPromotionMinor).toBe(orders[2]!.totalMinor);
    expect(p.stopped).toEqual([expect.objectContaining({ promotionId: 'p2', previousOrders: 1 })]);

    const t = (await api().get(`/analytics/tables?from=${d(-6)}&to=${today}&branchId=${branchId}`).set(as(owner, tenantId)).expect(200)).body;
    expect(t).toMatchObject({ orders: 3, guests: 7, days: 7 });
    const t1 = t.tables.find((x: { label: string }) => x.label === 'T1');
    expect(t1).toMatchObject({ orders: 2, guests: 6, medianMinutes: 45 });

    // 8 plates x 0.5 kg = 4 kg over 28 days; 26 kg left, so about 182 days.
    const s = (await api().get(`/analytics/forecast/stock?branchId=${branchId}`).set(as(owner, tenantId)).expect(200)).body;
    expect(s.label).toBe('ESTIMATE');
    expect(s.items[0]).toMatchObject({ name: 'Rice', onHand: 26, daysLeft: 182, belowReorder: false });
  });

  it('customers who stopped coming', async () => {
    const c = (await api().post('/customers').set(as(owner, tenantId)).send({ name: 'Nimal', phone: '0771234567' }).expect(201)).body;
    const at = (n: number) => `${d(n)}T06:00:00.000Z`;
    await api().post('/sync/push').set('Authorization', till).send({ events: pushEvents([paidSale(10, line(1), at(-80), { customerId: c.id }), paidSale(11, line(2), at(-60), { customerId: c.id })], 'io-c') }).expect(200);
    await app.get(CustomerIntelligenceService).refreshTenant(tenantId);
    const r = (await api().get('/analytics/lapsed-customers?days=45').set(as(owner, tenantId)).expect(200)).body;
    expect(r.customers).toEqual([expect.objectContaining({ customerId: c.id, name: 'Nimal', phoneEnd: '…567', orders: 2 })]);
    expect((await api().get('/analytics/lapsed-customers?days=90').set(as(owner, tenantId)).expect(200)).body.customers).toEqual([]);
  });
});

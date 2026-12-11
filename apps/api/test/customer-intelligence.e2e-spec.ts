/**
 * Customer intelligence, stage 8: purchase figures and customer groups are
 * worked out from paid orders when they sync, reach the tills, are used by
 * promotions, and stay inside their tenant. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type CustomerRecord, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import { PromotionsModule } from '../src/promotions/promotions.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { CustomerIntelligenceService } from '../src/customers/customer-intelligence.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `ci-key-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const uuid = (n: number) => `01938a6e-0000-7000-8000-${String(800000000000 + n)}`;
const DAY = 86_400_000;

runE2e('Customer figures and groups (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let other: UserEntity;
  let tenantId: string;
  let otherTenantId: string;
  let branchId: string;
  let till: string;
  let rice: string;
  let customerId: string;

  const api = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);

  /** A till order for the customer: `qty` fried rice at LKR 1,350, paid `daysAgo` days ago. */
  const order = (n: number, daysAgo: number, opts: { qty?: number; status?: PosOrder['status']; version?: number } = {}): PosOrder => {
    const id = uuid(n);
    const at = new Date(Date.now() - daysAgo * DAY).toISOString();
    const base: PosOrder = {
      id,
      receiptNo: `T1-${String(n).padStart(6, '0')}`,
      status: opts.status ?? 'PAID',
      channel: 'TAKEAWAY',
      tableLabel: null,
      guests: null,
      customerId,
      customerName: 'Saman Perera',
      customerPhone: '0771112233',
      deliveryAddress: null,
      note: null,
      orderDiscount: null,
      netMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
      discountMinor: 0,
      taxBreakdown: [],
      packVersion: SRI_LANKA_PACK.version,
      businessDate: at.slice(0, 10),
      openedBy: 'staff0000001',
      openedAt: at,
      updatedAt: at,
      version: opts.version ?? 3,
      voidReason: opts.status === 'VOIDED' ? 'Customer left' : null,
      payments: [],
      paidAt: opts.status === 'VOIDED' ? null : at,
      shiftId: null,
      kitchenTickets: [],
      lines: [
        {
          id: `${id.slice(0, -2)}r1`,
          position: 1,
          productId: rice,
          variantId: null,
          name: 'Fried rice',
          variantName: null,
          modifiers: [],
          quantity: opts.qty ?? 1,
          unitPriceMinor: 135000,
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
    return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
  };
  const push = async (o: PosOrder) => {
    const events: SyncPushEvent[] = [{ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);
    expect(res.body.results[0].status).toBe('APPLIED');
  };
  const stats = async () =>
    ((await db().query(`SELECT orders, "totalSpendMinor", "orders90", segments, "favouriteProducts" FROM customer_stats WHERE "customerId" = $1`, [customerId])) as {
      orders: number;
      totalSpendMinor: string;
      orders90: number;
      segments: string[];
      favouriteProducts: { id: string }[];
    }[])[0];
  const tillCustomer = async (since?: string) =>
    ((await api().get('/sync/customers').query(since ? { since } : {}).set('Authorization', till).expect(200)).body as CustomerRecord[]).find((c) => c.id === customerId);

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, CustomersModule, PromotionsModule, SyncModule]);
    owner = await makeUser(app, 'ci-owner@example.com');
    other = await makeUser(app, 'ci-other@example.com');
    const t = await setUpTenant(app, owner, 'Intel Cafe', 'IC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    otherTenantId = (await setUpTenant(app, other, 'Other Cafe', 'OC1')).tenantId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    const category = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ name: 'Fried rice', priceMinor: 135000, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', categoryId: category }).expect(201)).body.id;
    customerId = (await api().post('/customers').set(as(owner, tenantId)).send({ name: 'Saman Perera', phone: '0771112233' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('starts every restaurant with the built-in groups', async () => {
    const groups = (await api().get('/customer-segments').set(as(owner, tenantId)).expect(200)).body as { key: string; members: number; builtIn: boolean }[];
    expect(groups.map((g) => g.key).sort()).toEqual(['AT_RISK', 'DISCOUNT_ORIENTED', 'HIGH_SPENDING', 'INACTIVE', 'LOYAL', 'NEW', 'REGULAR', 'VIP']);
    expect(groups.every((g) => g.builtIn && g.members === 0)).toBe(true);
  });

  it('a first paid order makes the customer NEW; a voided order never counts', async () => {
    await push(order(1, 2));
    await push(order(2, 1, { status: 'VOIDED' }));
    const s = await stats();
    expect(s).toMatchObject({ orders: 1, totalSpendMinor: '135000', segments: ['NEW'] });
    expect(s!.favouriteProducts[0]!.id).toBe(rice);
  });

  it('three paid orders in 90 days make a REGULAR, and the till gets the group', async () => {
    const before = await tillCustomer();
    await push(order(3, 20));
    await push(order(4, 60, { qty: 2 }));
    expect(await stats()).toMatchObject({ orders: 3, orders90: 3, totalSpendMinor: String(135000 * 4), segments: ['REGULAR'] });
    // The customer's updatedAt moved, so a till pulling "changed since" gets the new group.
    const after = await tillCustomer(before!.updatedAt);
    expect(after).toMatchObject({ paidOrders: 3, segments: ['REGULAR'] });
    const summary = (await api().get(`/sync/customers/${customerId}/summary`).set('Authorization', till).expect(200)).body;
    expect(summary.segments).toEqual(['REGULAR']);
  });

  it('a refund takes the order out of the figures again', async () => {
    await push(order(4, 60, { qty: 2, status: 'REFUNDED', version: 5 }));
    expect(await stats()).toMatchObject({ orders: 2, segments: [] });
  });

  it('a manager can add a group with a rule; bad rules are refused with a reason', async () => {
    const bad = await api().post('/customer-segments').set(as(owner, tenantId)).send({ name: 'Nothing', rule: {} }).expect(400);
    expect(bad.body.message).toContain('Set at least one condition');
    await api().post('/customer-segments').set(as(owner, tenantId)).send({ name: 'Bad period', rule: { minOrders: 1, periodDays: 60 } }).expect(400);
    const rice2 = (await api().post('/customer-segments').set(as(owner, tenantId)).send({ name: 'Rice lovers', rule: { productIds: [rice], minOrders: 2 } }).expect(201)).body;
    expect(rice2).toMatchObject({ key: 'RICE_LOVERS', members: 1, builtIn: false });
    await api().post('/customer-segments').set(as(owner, tenantId)).send({ name: 'Rice lovers', rule: { minOrders: 1 } }).expect(409);
    const members = (await api().get('/customer-segments/RICE_LOVERS/members').set(as(owner, tenantId)).expect(200)).body;
    expect(members.map((m: { id: string }) => m.id)).toEqual([customerId]);
    const list = (await api().get('/customers').query({ segment: 'RICE_LOVERS' }).set(as(owner, tenantId)).expect(200)).body;
    expect(list.data.map((c: { id: string; segments: string[] }) => [c.id, c.segments])).toEqual([[customerId, ['RICE_LOVERS']]]);
    const profile = (await api().get(`/customers/${customerId}`).set(as(owner, tenantId)).expect(200)).body;
    expect(profile.segments).toEqual([{ key: 'RICE_LOVERS', name: 'Rice lovers' }]);

    // Switching a group off empties it; a starting group cannot be removed.
    await api().patch(`/customer-segments/${rice2.id}`).set(as(owner, tenantId)).send({ active: false }).expect(200);
    expect((await stats())!.segments).toEqual([]);
    const vip = ((await api().get('/customer-segments').set(as(owner, tenantId)).expect(200)).body as { id: string; key: string }[]).find((g) => g.key === 'VIP')!;
    await api().delete(`/customer-segments/${vip.id}`).set(as(owner, tenantId)).expect(400);
    await api().delete(`/customer-segments/${rice2.id}`).set(as(owner, tenantId)).expect(204);
  });

  it('time moves customers between groups in the nightly run', async () => {
    const intel = app.get(CustomerIntelligenceService);
    // 100 days from now the two orders are older than 90 days and 45 days: "at risk".
    await intel.refreshTenant(tenantId, new Date(Date.now() + 100 * DAY));
    expect((await stats())!.segments).toEqual([]); // 2 orders: AT_RISK needs 3
    await push(order(5, 3));
    await intel.refreshTenant(tenantId, new Date(Date.now() + 100 * DAY));
    expect((await stats())!.segments).toEqual(['AT_RISK']);
    const done = await intel.refreshAll();
    expect(done.tenants).toBeGreaterThanOrEqual(2);
    expect((await stats())!.segments).toEqual(['REGULAR']);
  });

  it('a group promotion is previewed with the customer’s real groups', async () => {
    const promo = {
      name: 'Regulars 10% off',
      description: null,
      type: 'SEGMENT',
      priority: 0,
      stacking: 'COMBINE',
      branchIds: [],
      startsOn: null,
      endsOn: null,
      startTime: null,
      endTime: null,
      days: [],
      minOrderMinor: null,
      customerIds: [],
      segments: ['REGULAR'],
      firstPurchaseOnly: false,
      loyaltyMembersOnly: false,
      couponCode: null,
      maxRedemptions: null,
      maxPerCustomer: null,
      budgetMinor: null,
      reward: { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000 },
    };
    const lines = [{ productId: rice, quantity: 1 }];
    const withCustomer = (await api().post('/promotions/preview').set(as(owner, tenantId)).send({ promotion: promo, lines, branchId, customerId }).expect(201)).body;
    expect(withCustomer.totals.discountMinor).toBe(13500);
    const walkIn = (await api().post('/promotions/preview').set(as(owner, tenantId)).send({ promotion: promo, lines, branchId }).expect(201)).body;
    expect(walkIn.totals.discountMinor).toBe(0);
  });

  it('suggests personal offers; a manager approves one into a promotion for that customer only', async () => {
    const intel = app.get(CustomerIntelligenceService);
    // Three recent paid rice orders and a birthday in 5 days.
    const today = new Date().toISOString().slice(0, 10);
    const birthday = new Date(Date.now() + 5 * DAY).toISOString().slice(5, 10);
    await api().patch(`/customers/${customerId}`).set(as(owner, tenantId)).send({ dateOfBirth: `1990-${birthday}` }).expect(200);
    await push(order(6, 8));
    await intel.refreshCustomers(tenantId, [customerId]);

    const made = (await api().post('/customer-recommendations/generate').set(as(owner, tenantId)).expect(201)).body;
    expect(made.created).toBe(2);
    const again = (await api().post('/customer-recommendations/generate').set(as(owner, tenantId)).expect(201)).body;
    expect(again.created).toBe(0); // one open suggestion of each kind per customer

    const list = (await api().get('/customer-recommendations').set(as(owner, tenantId)).expect(200)).body as { id: string; kind: string; reason: string; offer: string; estimatedCostMinor: number; customerName: string }[];
    expect(list.map((r) => r.kind).sort()).toEqual(['BIRTHDAY', 'FAVOURITE_ITEM']);
    const fav = list.find((r) => r.kind === 'FAVOURITE_ITEM')!;
    expect(fav).toMatchObject({ customerName: 'Saman Perera', reason: 'Bought Fried rice in 4 of 4 orders' });
    expect(fav.offer).toBe('10% off Fried rice, up to 3 times');
    expect(fav.estimatedCostMinor).toBeGreaterThan(0);

    // A cashier cannot approve; the manager approves at 15% instead of 10%.
    const cashier = await makeUser(app, 'ci-cashier@example.com');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    await api().post(`/customer-recommendations/${fav.id}/approve`).set(as(cashier, tenantId)).send({}).expect(403);
    await api().post(`/customer-recommendations/${fav.id}/approve`).set(as(owner, tenantId)).send({ percentBp: 9000 }).expect(400);
    const approved = (await api().post(`/customer-recommendations/${fav.id}/approve`).set(as(owner, tenantId)).send({ percentBp: 1500, note: 'Good customer' }).expect(201)).body;
    expect(approved).toMatchObject({ status: 'APPROVED', decisionNote: 'Good customer' });
    await api().post(`/customer-recommendations/${fav.id}/approve`).set(as(owner, tenantId)).send({}).expect(409);

    // The promotion is on, for this customer only, and reaches the till.
    const promo = (await api().get(`/promotions/${approved.promotionId}`).set(as(owner, tenantId)).expect(200)).body;
    expect(promo).toMatchObject({ status: 'ACTIVE', customerIds: [customerId], startsOn: today, maxPerCustomer: 3, reward: { scope: 'ITEMS', percentBp: 1500 } });
    expect(promo.name).toContain('15% off Fried rice');
    const feed = (await api().get('/sync/promotions').set('Authorization', till).expect(200)).body as { promotions: { id: string }[] };
    expect(feed.promotions.map((p) => p.id)).toContain(approved.promotionId);

    const birthdayOne = list.find((r) => r.kind === 'BIRTHDAY')!;
    const rejected = (await api().post(`/customer-recommendations/${birthdayOne.id}/reject`).set(as(owner, tenantId)).send({ note: 'Not this year' }).expect(201)).body;
    expect(rejected).toMatchObject({ status: 'REJECTED', promotionId: null });
    // Decided ones are not suggested again for 30 days.
    expect((await api().post('/customer-recommendations/generate').set(as(owner, tenantId)).expect(201)).body.created).toBe(0);
    expect((await api().get('/customer-recommendations/summary').set(as(owner, tenantId)).expect(200)).body).toEqual({ pending: 0, approved: 1 });
    const audit = (await db().query(`SELECT action FROM audit_log WHERE "tenantId" = $1 AND "entityType" = 'customer_recommendation' ORDER BY "createdAt"`, [tenantId])) as { action: string }[];
    expect(audit.map((a) => a.action)).toEqual(['recommendation.approved', 'recommendation.rejected']);
  });

  it('another restaurant sees none of it', async () => {
    const theirs = (await api().get('/customer-segments').set(as(other, otherTenantId)).expect(200)).body as { key: string; members: number }[];
    expect(theirs.every((g) => g.members === 0)).toBe(true);
    expect((await api().get('/customer-segments/REGULAR/members').set(as(other, otherTenantId)).expect(200)).body).toEqual([]);
    expect((await api().get('/customer-recommendations?status=ALL').set(as(other, otherTenantId)).expect(200)).body).toEqual([]);
    const mine = (await api().get('/customer-recommendations?status=ALL').set(as(owner, tenantId)).expect(200)).body as { id: string }[];
    await api().post(`/customer-recommendations/${mine[0]!.id}/reject`).set(as(other, otherTenantId)).send({}).expect(404);
    await api().get('/customer-segments').set(as(owner, otherTenantId)).expect(403);
  });
});

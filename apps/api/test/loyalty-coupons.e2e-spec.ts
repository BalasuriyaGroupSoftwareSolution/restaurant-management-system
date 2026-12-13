/**
 * Loyalty and coupons, stage 10: unique coupon codes reach the tills, are
 * counted from synced orders and flagged when used too often; loyalty points
 * are earned and used on synced orders exactly once, taken back on a refund,
 * and every change is recorded. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type CustomerRecord, type OrderLoyaltyRedemption, type OrderPromotions, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import type { PromotionFeed } from '@dineflow/promotion-core';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import { PromotionsModule } from '../src/promotions/promotions.module.js';
import { LoyaltyModule } from '../src/loyalty/loyalty.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `loy-key-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const uuid = (n: number) => `01938a6e-0000-7000-8000-${String(700000000000 + n)}`;

runE2e('Loyalty points and coupons (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let tenantId: string;
  let branchId: string;
  let till: string;
  let rice: string;
  let customerId: string;
  let couponPromo: string;
  let codes: string[];

  const api = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);
  const today = new Date().toISOString().slice(0, 10);

  /** A paid order for the customer: one fried rice at LKR 1,350, with a coupon or points if given. */
  const order = (n: number, opts: { status?: PosOrder['status']; version?: number; coupon?: string; points?: number; till?: string } = {}): PosOrder => {
    const id = uuid(n);
    const at = new Date().toISOString();
    const lineId = `${id.slice(0, -2)}r1`;
    const promoOff = opts.coupon ? 13500 : 0; // 10% of the order
    const promotions: OrderPromotions | null = opts.coupon
      ? {
          applied: [{ promotionId: couponPromo, version: 1, name: 'Welcome 10%', type: 'COUPON', discountMinor: promoOff, orderDiscountMinor: promoOff, freeUnits: 0, times: 1, couponCode: opts.coupon, lines: [] }],
          skipped: [],
          orderDiscountMinor: promoOff,
          totalDiscountMinor: promoOff,
          date: today,
          time: '10:30',
          weekday: new Date().getDay(),
          couponCodes: [opts.coupon],
          excluded: [],
          paused: null,
        }
      : null;
    const loyalty: OrderLoyaltyRedemption | null = opts.points ? { customerId, points: opts.points, pointValueMinor: 100, amountMinor: opts.points * 100 } : null;
    const base: PosOrder = {
      id,
      receiptNo: `${opts.till ?? 'T1'}-${String(n).padStart(6, '0')}`,
      status: opts.status ?? 'PAID',
      channel: 'TAKEAWAY',
      tableLabel: null,
      guests: null,
      customerId,
      customerName: 'Nadeesha Silva',
      customerPhone: '0773334455',
      deliveryAddress: null,
      note: null,
      orderDiscount: null,
      netMinor: 0,
      taxMinor: 0,
      totalMinor: 0,
      discountMinor: 0,
      taxBreakdown: [],
      packVersion: SRI_LANKA_PACK.version,
      businessDate: today,
      openedBy: 'staff0000001',
      openedAt: at,
      updatedAt: at,
      version: opts.version ?? 3,
      voidReason: null,
      payments: [],
      paidAt: at,
      shiftId: null,
      kitchenTickets: [],
      lines: [
        {
          id: lineId,
          position: 1,
          productId: rice,
          variantId: null,
          name: 'Fried rice',
          variantName: null,
          modifiers: [],
          quantity: 1,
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
      promotions,
      loyalty,
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
  };
  const push = async (o: PosOrder, expected = 'APPLIED', device = till) => {
    const events: SyncPushEvent[] = [{ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', device).send({ events }).expect(200);
    expect(res.body.results[0]).toMatchObject({ status: expected });
    return res.body.results[0];
  };
  const feed = async () => (await api().get('/sync/promotions').set('Authorization', till).expect(200)).body as PromotionFeed;
  const account = async () => (await api().get(`/customers/${customerId}/loyalty`).set(as(owner, tenantId)).expect(200)).body;
  const redemption = async (n: number) =>
    ((await db().query(`SELECT r.status, r.note, r."couponCode" FROM promotion_redemption r JOIN sales_order o ON o.id = r."salesOrderId" WHERE o."tenantId" = $1 AND o."posOrderId" = $2`, [tenantId, uuid(n)])) as {
      status: string;
      note: string | null;
      couponCode: string;
    }[])[0]!;

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, CustomersModule, PromotionsModule, LoyaltyModule, SyncModule]);
    owner = await makeUser(app, 'loy-owner@example.com');
    cashier = await makeUser(app, 'loy-cashier@example.com');
    const t = await setUpTenant(app, owner, 'Loyal Cafe', 'LC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    const category = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ name: 'Fried rice', priceMinor: 135000, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', categoryId: category }).expect(201)).body.id;
    customerId = (await api().post('/customers').set(as(owner, tenantId)).send({ name: 'Nadeesha Silva', phone: '0773334455' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('issues unique coupon codes only for a promotion that uses them, and sends them to the till', async () => {
    const promo = {
      name: 'Welcome 10%',
      description: null,
      type: 'COUPON',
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
      segments: [],
      firstPurchaseOnly: false,
      loyaltyMembersOnly: false,
      couponCode: null,
      uniqueCoupons: true,
      maxRedemptions: null,
      maxPerCustomer: null,
      budgetMinor: null,
      reward: { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000 },
    };
    // Shared code and unique codes together are refused.
    await api().post('/promotions').set(as(owner, tenantId)).send({ ...promo, couponCode: 'WELCOME' }).expect(400);
    couponPromo = (await api().post('/promotions').set(as(owner, tenantId)).send(promo).expect(201)).body.id;
    await api().post(`/promotions/${couponPromo}/submit`).set(as(owner, tenantId)).expect(201);
    await api().post(`/promotions/${couponPromo}/approve`).set(as(owner, tenantId)).expect(201);

    await api().post(`/promotions/${couponPromo}/coupons`).set(as(cashier, tenantId)).send({ count: 3 }).expect(403);
    await api().post(`/promotions/${couponPromo}/coupons`).set(as(owner, tenantId)).send({ count: 2, customerId }).expect(400); // one code per customer
    codes = (await api().post(`/promotions/${couponPromo}/coupons`).set(as(owner, tenantId)).send({ count: 3, prefix: 'hello', maxUses: 1 }).expect(201)).body.codes;
    expect(codes).toHaveLength(3);
    expect(new Set(codes).size).toBe(3);
    expect(codes.every((c) => /^HELLO-[A-Z2-9]{6}$/.test(c))).toBe(true);

    const f = await feed();
    expect(f.promotions.find((p) => p.id === couponPromo)?.uniqueCoupons).toBe(true);
    expect(Object.keys(f.coupons ?? {}).sort()).toEqual([...codes].sort());
    expect(f.coupons![codes[0]!]).toMatchObject({ promotionId: couponPromo, maxUses: 1, uses: 0, customerId: null });
    expect(f.loyalty).toBeNull(); // programme off
  });

  it('counts a code once; a second use (offline till) is flagged, and a voided code leaves the till', async () => {
    await push(order(1, { coupon: codes[0] }));
    const first = await redemption(1);
    expect(first).toMatchObject({ status: 'VALID', couponCode: codes[0] });
    const check = (await db().query(`SELECT "promoCheck" FROM sales_order WHERE "posOrderId" = $1`, [uuid(1)])) as { promoCheck: string }[];
    expect(check[0]!.promoCheck).toBe('OK');

    await push(order(2, { coupon: codes[0] }));
    expect(await redemption(2)).toMatchObject({ status: 'FLAGGED', note: `Coupon ${codes[0]} used more times than allowed` });

    const list = (await api().get(`/promotions/${couponPromo}/coupons`).set(as(owner, tenantId)).expect(200)).body as { id: string; code: string; uses: number; state: string; flagged: number }[];
    expect(list.find((c) => c.code === codes[0])).toMatchObject({ uses: 1, state: 'USED', flagged: 1 });
    expect((await feed()).coupons![codes[0]!]!.uses).toBe(1);

    const other = list.find((c) => c.code === codes[1])!;
    await api().post(`/coupons/${other.id}/void`).set(as(owner, tenantId)).expect(201);
    expect(Object.keys((await feed()).coupons ?? {})).not.toContain(codes[1]);

    const report = (await api().get('/coupons/report').set(as(owner, tenantId)).expect(200)).body as { id: string; issued: number; voided: number; codesUsed: number; uses: number; flagged: number; discountMinor: number }[];
    expect(report.find((r) => r.id === couponPromo)).toMatchObject({ issued: 3, voided: 1, codesUsed: 1, uses: 1, flagged: 1, discountMinor: 13500 });
  });

  it('earns nothing while the loyalty programme is off', async () => {
    await push(order(10));
    expect(await account()).toMatchObject({ enabled: false, member: false, points: 0 });
  });

  it('a manager switches loyalty on; bad settings are refused with a reason', async () => {
    const settings = { enabled: true, spendPerPointMinor: 10000, pointValueMinor: 100, minRedeemPoints: 10, maxRedeemBp: 5000, tiers: [{ key: 'GOLD', name: 'Gold', minSpendMinor: 700000, earnBp: 15000 }] };
    await api().put('/loyalty').set(as(cashier, tenantId)).send(settings).expect(403);
    const bad = await api().put('/loyalty').set(as(owner, tenantId)).send({ ...settings, tiers: [...settings.tiers, { ...settings.tiers[0] }] }).expect(400);
    expect(bad.body.message).toContain('Tier code GOLD is used twice');
    await api().put('/loyalty').set(as(owner, tenantId)).send(settings).expect(200);
    expect((await feed()).loyalty).toEqual({ enabled: true, spendPerPointMinor: 10000, pointValueMinor: 100, minRedeemPoints: 10, maxRedeemBp: 5000 });
  });

  it('earns points on a paid order exactly once, however often it arrives', async () => {
    await push(order(11)); // LKR 1,350 paid: 13 points
    await push(order(11), 'STALE'); // the same version again
    await push(order(11, { version: 4 })); // a later version of the same paid order
    const a = await account();
    expect(a).toMatchObject({ member: true, points: 13, lifetimeEarned: 13, valueMinor: 1300 });
    expect(a.history).toHaveLength(1);
    expect(a.history[0]).toMatchObject({ kind: 'EARN', points: 13, balanceAfter: 13, receiptNo: 'T1-000011' });
    // The till gets the balance with the customer.
    const tillCustomers = (await api().get('/sync/customers').set('Authorization', till).expect(200)).body as CustomerRecord[];
    expect(tillCustomers.find((c) => c.id === customerId)).toMatchObject({ loyaltyPoints: 13 });
  });

  it('points used on an order are taken off once, and the order earns on what was paid', async () => {
    const o = order(12, { points: 10 });
    expect(o.totalMinor).toBe(134000); // LKR 10 of points off; tax worked out by the tax engine on the rest
    await push(o);
    await push(order(12, { points: 10, version: 4 }));
    const a = await account();
    expect(a.points).toBe(13 - 10 + 13);
    expect(a.lifetimeRedeemed).toBe(10);
    expect(a.history.map((h: { kind: string; points: number }) => `${h.kind} ${h.points}`).sort()).toEqual(['EARN 13', 'EARN 13', 'REDEEM -10'].sort());
  });

  it('spending moves the customer into a tier, which earns faster', async () => {
    // Orders 1, 2, 10, 11, 12 and 13 paid: LKR 7,820 in the last 365 days, past Gold's LKR 7,000.
    await push(order(13));
    const a = await account();
    expect(a.tier).toEqual({ key: 'GOLD', name: 'Gold' });
    await push(order(14)); // 13 points x 1.5
    expect((await account()).history[0]).toMatchObject({ kind: 'EARN', points: 19 });
  });

  it('tier benefit: a promotion limited to Gold needs the tiers module, applies only to Gold customers, and reaches the till', async () => {
    const gold = {
      name: 'Gold 10%', description: null, type: 'CUSTOMER', priority: 0, stacking: 'COMBINE', branchIds: [], startsOn: null, endsOn: null, startTime: null, endTime: null, days: [],
      minOrderMinor: null, customerIds: [], segments: [], firstPurchaseOnly: false, loyaltyMembersOnly: false, loyaltyTiers: ['gold'], couponCode: null, uniqueCoupons: false,
      maxRedemptions: null, maxPerCustomer: null, budgetMinor: null, reward: { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000 },
    };
    const entitlements = app.get(EntitlementsService);
    await entitlements.changeTenantFeature(owner.id, tenantId, 'loyalty.tiers', { status: 'SUSPENDED', source: 'GRANT', note: 'e2e' });
    await api().post('/promotions').set(as(owner, tenantId)).send(gold).expect(403);
    await entitlements.changeTenantFeature(owner.id, tenantId, 'loyalty.tiers', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    const made = (await api().post('/promotions').set(as(owner, tenantId)).send(gold).expect(201)).body;
    expect(made.loyaltyTiers).toEqual(['GOLD']);

    // The customer is Gold (previous test): the preview gives the discount; with no customer it does not.
    const preview = (customer: string | null) => api().post('/promotions/preview').set(as(owner, tenantId)).send({ promotion: gold, lines: [{ productId: rice, quantity: 1 }], customerId: customer }).expect(201);
    expect((await preview(customerId)).body.applied).toHaveLength(1);
    expect((await preview(null)).body.skipped[0]).toMatchObject({ reason: 'CUSTOMER_NEEDED' });

    await api().post(`/promotions/${made.id}/submit`).set(as(owner, tenantId)).expect(201);
    await api().post(`/promotions/${made.id}/approve`).set(as(owner, tenantId)).expect(201);
    expect((await feed()).promotions.find((p) => p.id === made.id)?.loyaltyTiers).toEqual(['GOLD']);
    // Archived so the later tests' totals stay as they were.
    await api().post(`/promotions/${made.id}/end`).set(as(owner, tenantId)).expect(201);
  });

  it('a refund gives back the points used and takes back the points earned, once', async () => {
    const before = (await account()).points;
    await push(order(12, { points: 10, status: 'REFUNDED', version: 6 }));
    await push(order(12, { points: 10, status: 'REFUNDED', version: 7 }));
    const a = await account();
    expect(a.points).toBe(before - 13 + 10);
    expect(a.history.filter((h: { kind: string }) => h.kind === 'REVERSE')).toHaveLength(2);
  });

  it('a manager adjusts points with a reason; it is audited, and a cashier cannot', async () => {
    const before = (await account()).points;
    await api().post(`/customers/${customerId}/loyalty/adjust`).set(as(cashier, tenantId)).send({ points: 50, reason: 'Gift' }).expect(403);
    await api().post(`/customers/${customerId}/loyalty/adjust`).set(as(owner, tenantId)).send({ points: 0, reason: 'Nothing' }).expect(400);
    const a = (await api().post(`/customers/${customerId}/loyalty/adjust`).set(as(owner, tenantId)).send({ points: 50, reason: 'Sorry for the wait' }).expect(201)).body;
    expect(a.points).toBe(before + 50);
    expect(a.history[0]).toMatchObject({ kind: 'ADJUST', points: 50, note: 'Sorry for the wait' });
    const audit = (await db().query(`SELECT action, detail FROM audit_log WHERE "tenantId" = $1 AND action LIKE 'loyalty.%' ORDER BY "createdAt"`, [tenantId])) as { action: string }[];
    expect(audit.map((x) => x.action)).toEqual(['loyalty.settings', 'loyalty.adjust']);

    const report = (await api().get('/loyalty').set(as(owner, tenantId)).expect(200)).body;
    expect(report).toMatchObject({ members: 1, outstandingPoints: a.points, outstandingValueMinor: a.points * 100, adjusted: 50 });
    expect(report.byTier).toEqual([{ key: 'GOLD', name: 'Gold', members: 1 }]);
  });

  it('two tills offline at once: a single-use code counts once and the other use is flagged; points used twice show below zero until a refund', async () => {
    const till2 = await pairTerminal(app, owner, tenantId, branchId, 'T2');
    // Both tills had the code and the balance from their last pull, then lost the internet.
    await push(order(30, { coupon: codes[2] }));
    await push(order(31, { coupon: codes[2], till: 'T2' }), 'APPLIED', till2);
    expect(await redemption(30)).toMatchObject({ status: 'VALID' });
    expect(await redemption(31)).toMatchObject({ status: 'FLAGGED', note: `Coupon ${codes[2]} used more times than allowed` });

    const balance = (await account()).points;
    await push(order(32, { points: balance }));
    await push(order(33, { points: balance, till: 'T2' }), 'APPLIED', till2);
    const after = await account();
    expect(after.points).toBeLessThan(0);
    const second = after.history.find((h: { kind: string; receiptNo: string }) => h.kind === 'REDEEM' && h.receiptNo === 'T2-000033');
    expect(second.note).toBe('Balance went below zero (points used on two tills offline?)');

    // The manager refunds the second sale: the points come back and the balance is right again.
    await push(order(33, { points: balance, till: 'T2', status: 'REFUNDED', version: 5 }), 'APPLIED', till2);
    expect((await account()).points).toBeGreaterThanOrEqual(0);
  });

  it('a till cannot give more discount than the points are worth', async () => {
    const o = order(20, { points: 5 });
    const events: SyncPushEvent[] = [{ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: { ...o, loyalty: { ...o.loyalty!, amountMinor: 999999 } }, createdAt: o.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);
    expect(res.body.results[0]).toMatchObject({ status: 'REJECTED' });
    expect(res.body.results[0].error).toContain('loyalty');
  });

  it('another restaurant sees none of the points or codes, and cannot change them', async () => {
    const other = await makeUser(app, 'loy-other@example.com');
    const otherTenantId = (await setUpTenant(app, other, 'Other Cafe', 'OL1')).tenantId;
    const as2 = as(other, otherTenantId);
    // Their own programme: off, nobody in it.
    const report = (await api().get('/loyalty').set(as2).expect(200)).body as { program: { enabled: boolean }; members: number };
    expect(report.program.enabled).toBe(false);
    expect(report.members).toBe(0);
    // Our customer's balance and history are not shown to them, and they cannot add points.
    const seen = (await api().get(`/customers/${customerId}/loyalty`).set(as2).expect(200)).body as { member: boolean; points: number; history: unknown[] };
    expect(seen).toMatchObject({ member: false, points: 0, history: [] });
    await api().post(`/customers/${customerId}/loyalty/adjust`).set(as2).send({ points: 500, reason: 'try' }).expect(404);
    // Our codes are not listed, issued or voidable from their account.
    expect((await api().get(`/promotions/${couponPromo}/coupons`).set(as2).expect(200)).body).toEqual([]);
    expect((await api().get('/coupons/report').set(as2).expect(200)).body).toEqual([]);
    await api().post(`/promotions/${couponPromo}/coupons`).set(as2).send({ count: 1 }).expect(404);
    const mine = (await api().get(`/promotions/${couponPromo}/coupons`).set(as(owner, tenantId)).expect(200)).body as { id: string }[];
    await api().post(`/coupons/${mine[0]!.id}/void`).set(as2).send({}).expect(404);
    // And our staff header with their restaurant id is refused.
    await api().get('/loyalty').set(as(owner, otherTenantId)).expect(403);
  });
});

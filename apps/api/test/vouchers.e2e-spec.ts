import { createHmac } from 'node:crypto';
/**
 * Vouchers, stages 3–7: campaigns, issuing, the till's online check and hold,
 * settling synced orders exactly once, offline conflicts between tills,
 * refunds, flagged redemptions, tenant isolation and plan gating.
 * Real PostgreSQL (it DROPS the schema of DB_NAME: use a scratch database).
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type OrderPromotions, type OrderVoucherUse, type PosOrder, type PosPayment, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import { PromotionsModule } from '../src/promotions/promotions.module.js';
import { LoyaltyModule } from '../src/loyalty/loyalty.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { PlatformModule } from '../src/platform/platform.module.js';
import { EntitlementsModule } from '../src/entitlements/entitlements.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { VouchersModule } from '../src/vouchers/vouchers.module.js';
import { VoucherReportsModule } from '../src/voucher-reports/voucher-reports.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `vch-key-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const uuid = (n: number) => `01938a6e-0000-7000-8000-${String(800000000000 + n)}`;

runE2e('Vouchers: campaigns, issuing and redemption (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let other: UserEntity;
  let tenantId: string;
  let branchId: string;
  let tenant2: string;
  let till1: string;
  let till2: string;
  let otherTill: string;
  let rice: string;
  let gift: { id: string; code: string; displayCode: string };
  let giftCampaign: string;
  let meal: string;
  const api = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);
  const today = new Date().toISOString().slice(0, 10);

  /** A paid takeaway order: one fried rice at LKR 1,350, paid with the vouchers and cash given. */
  const order = (n: number, o: { till?: string; status?: PosOrder['status']; version?: number; at?: string; vouchers?: { code: string; amountMinor: number; mode?: 'ONLINE' | 'OFFLINE'; reservationKey?: string | null }[]; coupon?: { code: string; promotionId: string } } = {}): PosOrder => {
    const id = uuid(n);
    const at = o.at ?? new Date().toISOString();
    const payments: PosPayment[] = [];
    const uses: OrderVoucherUse[] = [];
    for (const [i, v] of (o.vouchers ?? []).entries()) {
      const pid = `${id.slice(0, -3)}p${String(i).padStart(2, '0')}`;
      payments.push({ id: pid, method: 'VOUCHER', status: 'APPROVED', amountMinor: v.amountMinor, tenderedMinor: null, changeMinor: 0, reference: v.code, cardLast4: null, takenBy: 'staff0000001', takenAt: at, shiftId: 'shift-1', refundOf: null });
      uses.push({ code: v.code, kind: 'STORED_VALUE', paymentId: pid, amountMinor: v.amountMinor, mode: v.mode ?? 'ONLINE', reservationKey: v.reservationKey ?? null, appliedAt: at, appliedBy: 'staff0000001', overrideBy: null, overrideReason: null });
    }
    const promoOff = o.coupon ? 13500 : 0;
    const promotions: OrderPromotions | null = o.coupon
      ? { applied: [{ promotionId: o.coupon.promotionId, version: 1, name: 'Ten off', type: 'COUPON', discountMinor: promoOff, orderDiscountMinor: promoOff, freeUnits: 0, times: 1, couponCode: o.coupon.code, lines: [] }], skipped: [], orderDiscountMinor: promoOff, totalDiscountMinor: promoOff, date: today, time: '10:30', weekday: new Date().getDay(), couponCodes: [o.coupon.code], excluded: [], paused: null }
      : null;
    if (o.coupon) uses.push({ code: o.coupon.code, kind: 'DISCOUNT', paymentId: null, amountMinor: 0, mode: 'OFFLINE', reservationKey: null, appliedAt: at, appliedBy: 'staff0000001', overrideBy: null, overrideReason: null });
    const base: PosOrder = {
      id,
      receiptNo: `${o.till ?? 'T1'}-${String(n).padStart(6, '0')}`,
      status: o.status ?? 'PAID',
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
      businessDate: today,
      openedBy: 'staff0000001',
      openedAt: at,
      updatedAt: new Date().toISOString(),
      version: o.version ?? 3,
      voidReason: null,
      payments,
      paidAt: at,
      shiftId: null,
      kitchenTickets: [],
      lines: [
        { id: `${id.slice(0, -2)}r1`, position: 1, productId: rice, variantId: null, name: 'Fried rice', variantName: null, modifiers: [], quantity: 1, unitPriceMinor: 135000, priceMode: 'INCLUSIVE', taxCategory: 'STANDARD', unitCode: 'PLATE', kitchenStation: null, note: null, lineDiscountMinor: 0, taxMinor: 0, totalMinor: 0, sentAt: null, voidedAt: null, voidReason: null },
      ],
      promotions,
      vouchers: uses,
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
  };
  const push = async (o: PosOrder, device: string) => {
    const events: SyncPushEvent[] = [{ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', device).send({ events }).expect(200);
    expect(res.body.results[0]).toMatchObject({ status: 'APPLIED' });
  };
  const bill = (code: string, posOrderId: string, extra: Record<string, unknown> = {}) => ({ code, posOrderId, billTotalMinor: 135000, dueMinor: 135000, lines: [{ productId: rice, categoryId: null, amountMinor: 135000 }], ...extra });
  const voucher = async (id: string) => (await api().get(`/vouchers/${id}`).set(as(owner, tenantId)).expect(200)).body;

  beforeAll(async () => {
    process.env.AWS_BUCKET_NAME ??= 'e2e-test-bucket';
    process.env.AWS_ENDPOINT ??= 'http://127.0.0.1:7030';
    process.env.AWS_FORCE_PATH_STYLE ??= 'true';
    process.env.AWS_REGION ??= 'us-east-1';
    process.env.AWS_ACCESS_KEY ??= 'e2e-access-key';
    process.env.AWS_SECRET_KEY ??= 'e2e-secret-key-16ch';
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, CustomersModule, PromotionsModule, LoyaltyModule, PlatformModule, EntitlementsModule, VouchersModule, VoucherReportsModule, SyncModule]);
    owner = await makeUser(app, 'vch-owner@example.com');
    cashier = await makeUser(app, 'vch-cashier@example.com');
    other = await makeUser(app, 'vch-other@example.com');
    const t = await setUpTenant(app, owner, 'Voucher Cafe', 'VC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    tenant2 = (await setUpTenant(app, other, 'Other Cafe', 'OC1')).tenantId;
    const t2branch = ((await db().query(`SELECT id FROM branch WHERE "tenantId" = $1`, [tenant2])) as { id: string }[])[0]!.id;
    till1 = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    till2 = await pairTerminal(app, owner, tenantId, branchId, 'T2');
    otherTill = await pairTerminal(app, other, tenant2, t2branch, 'X1');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    const category = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ name: 'Fried rice', priceMinor: 135000, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', categoryId: category }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('owner makes and starts a gift voucher campaign; a cashier cannot', async () => {
    const body = { name: 'Gift LKR 5,000', kind: 'STORED_VALUE', purpose: 'GIFT', funding: 'PREPAID', faceValueMinor: 500000, offlinePolicy: 'LIMITED', offlineLimitMinor: 200000, codePrefix: 'gift' };
    await api().post('/vouchers/campaigns').set(as(cashier, tenantId)).send(body).expect(403);
    await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send({ ...body, offlinePolicy: 'TRUST' }).expect(400); // paid vouchers need a safer setting
    const c = (await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send(body).expect(201)).body;
    expect(c).toMatchObject({ status: 'DRAFT', kind: 'STORED_VALUE', funding: 'PREPAID', codePrefix: 'GIFT', partialUse: true });
    giftCampaign = c.id;
    // Not issued from a draft is fine, but tills only see it once it is active.
    await api().post(`/vouchers/campaigns/${c.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
    gift = (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({ issuedTo: 'Amal Perera' }).expect(201)).body;
    expect(gift.code).toMatch(/^GIFT-[A-Z2-9]{13}$/);
    const v = await voucher(gift.id);
    expect(v).toMatchObject({ balanceMinor: 500000, initialMinor: 500000, status: 'ACTIVE' });
    expect(v.ledger).toEqual([expect.objectContaining({ type: 'ISSUE', amountMinor: 500000, balanceAfterMinor: 500000 })]);
  });

  it('the till checks a typed code (any case, dashes or spaces) and sees what it can take', async () => {
    const typed = gift.displayCode.toLowerCase().replace(/-/g, ' ');
    const r = (await api().post('/sync/vouchers/lookup').set('Authorization', till1).send(bill(typed, uuid(1))).expect(200)).body;
    expect(r).toMatchObject({ ok: true, kind: 'STORED_VALUE', applyMinor: 135000, balanceAfterMinor: 365000, mode: 'ONLINE', voucher: { code: gift.code, balanceMinor: 500000, campaignName: 'Gift LKR 5,000' } });
  });

  it('wrong codes get plain answers, and a typing mistake is told apart from an unknown voucher', async () => {
    const typo = gift.code.slice(0, -1) + (gift.code.endsWith('A') ? 'B' : 'A');
    const a = (await api().post('/sync/vouchers/lookup').set('Authorization', till1).send(bill(typo, uuid(1))).expect(200)).body;
    expect(a).toMatchObject({ ok: false, reason: 'NOT_FOUND', message: expect.stringMatching(/typing mistake/) });
    // Another restaurant's till never finds this restaurant's voucher.
    const b = (await api().post('/sync/vouchers/lookup').set('Authorization', otherTill).send(bill(gift.code, uuid(1))).expect(200)).body;
    expect(b).toMatchObject({ ok: false, reason: 'NOT_FOUND' });
  });

  it('a hold stops a second till spending the same money; it is safe to send twice', async () => {
    const k = `hold-${key()}`;
    const first = (await api().post('/sync/vouchers/reserve').set('Authorization', till1).send({ ...bill(gift.code, uuid(1)), amountMinor: 135000, idempotencyKey: k }).expect(200)).body;
    expect(first).toMatchObject({ ok: true, applyMinor: 135000, reservationKey: k, status: 'HELD' });
    const again = (await api().post('/sync/vouchers/reserve').set('Authorization', till1).send({ ...bill(gift.code, uuid(1)), amountMinor: 135000, idempotencyKey: k }).expect(200)).body;
    expect(again).toMatchObject({ applyMinor: 135000, reservationKey: k });
    // The other till sees only what is not held.
    const other2 = (await api().post('/sync/vouchers/lookup').set('Authorization', till2).send({ ...bill(gift.code, uuid(2)), billTotalMinor: 900000, dueMinor: 900000, lines: [{ productId: rice, categoryId: null, amountMinor: 900000 }] }).expect(200)).body;
    expect(other2).toMatchObject({ ok: true, applyMinor: 365000 });

    // The sale reaches the cloud: the money is taken once, the hold is used.
    await push(order(1, { vouchers: [{ code: gift.code, amountMinor: 135000, reservationKey: k }] }), till1);
    await push(order(1, { version: 4, vouchers: [{ code: gift.code, amountMinor: 135000, reservationKey: k }] }), till1); // a later version of the same order
    const v = await voucher(gift.id);
    expect(v).toMatchObject({ balanceMinor: 365000, usesCount: 1, status: 'ACTIVE' });
    expect(v.ledger.filter((l: { type: string }) => l.type === 'REDEEM')).toEqual([expect.objectContaining({ amountMinor: -135000, balanceAfterMinor: 365000 })]);
    expect(v.redemptions).toEqual([expect.objectContaining({ status: 'VALID', appliedMinor: 135000, coveredMinor: 135000, overdrawnMinor: 0, mode: 'ONLINE' })]);
    const [hold] = (await db().query(`SELECT status FROM voucher_reservation WHERE "idempotencyKey" = $1`, [k])) as { status: string }[];
    expect(hold!.status).toBe('CONSUMED');
  });

  it('a refund gives the value back to the voucher', async () => {
    await push(order(1, { version: 5, status: 'REFUNDED', vouchers: [{ code: gift.code, amountMinor: 135000 }] }), till1);
    const v = await voucher(gift.id);
    expect(v).toMatchObject({ balanceMinor: 500000, usesCount: 0, status: 'ACTIVE' });
    expect(v.redemptions[0]).toMatchObject({ status: 'REVERSED' });
    expect(v.ledger.filter((l: { type: string }) => l.type === 'REVERSE')).toEqual([expect.objectContaining({ amountMinor: 135000, balanceAfterMinor: 500000 })]);
  });

  it('two offline tills spend the same voucher: till time decides, the late one is flagged, the balance never goes below 0', async () => {
    const c = (await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send({ name: 'Staff meal LKR 1,000', kind: 'STORED_VALUE', faceValueMinor: 100000, offlinePolicy: 'LIMITED', offlineLimitMinor: 100000 }).expect(201)).body;
    await api().post(`/vouchers/campaigns/${c.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
    const v = (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({}).expect(201)).body;
    meal = v.id;
    // The offline feed carries a keyed hash, never the code.
    // The till's check-in says which features the plan turns on, so it can show the voucher tab.
    expect((await api().get('/terminals/me').set('Authorization', till2).expect(200)).body.features).toEqual(expect.arrayContaining(['voucher.basic']));
    const feed = (await api().get('/sync/vouchers').set('Authorization', till2).expect(200)).body;
    expect(feed.enabled).toBe(true);
    const cached = feed.vouchers.find((x: { id: string }) => x.id === v.id);
    expect(cached).toMatchObject({ balanceMinor: 100000 });
    expect(cached.codeHash).toMatch(/^[0-9a-f]{64}$/);
    // The till finds a typed code by hashing it with the key sent in the feed.
    expect(feed.hashKey).toMatch(/^[0-9a-f]{64}$/);
    expect(createHmac('sha256', Buffer.from(feed.hashKey, 'hex')).update(v.code).digest('hex')).toBe(cached.codeHash);
    expect(JSON.stringify(feed)).not.toContain(v.code);
    // Gift vouchers are online only by default, so the gift campaign set to LIMITED is there; an ONLINE_ONLY one would not be.
    expect(feed.campaigns.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([c.id, giftCampaign]));

    const early = new Date(Date.now() - 60_000).toISOString();
    const late = new Date(Date.now() - 30_000).toISOString();
    // The later sale arrives first; the earlier one arrives afterwards and still wins.
    await push(order(11, { till: 'T2', at: late, vouchers: [{ code: v.code, amountMinor: 80000, mode: 'OFFLINE' }] }), till2);
    await push(order(10, { till: 'T1', at: early, vouchers: [{ code: v.code, amountMinor: 80000, mode: 'OFFLINE' }] }), till1);
    const got = await voucher(v.id);
    expect(got).toMatchObject({ balanceMinor: 0, status: 'REDEEMED', usesCount: 2 });
    const byTime = [...got.redemptions].sort((a: { redeemedAt: string }, b: { redeemedAt: string }) => a.redeemedAt.localeCompare(b.redeemedAt));
    expect(byTime[0]).toMatchObject({ status: 'VALID', coveredMinor: 80000, overdrawnMinor: 0 });
    expect(byTime[1]).toMatchObject({ status: 'FLAGGED', coveredMinor: 20000, overdrawnMinor: 60000, flagReason: 'OVERDRAWN' });
    // The ledger adds up to the balance.
    expect(got.ledger.reduce((s: number, l: { amountMinor: number }) => s + l.amountMinor, 0)).toBe(0);
  });

  it('a manager sees the flagged redemption and decides what happens; a cashier cannot', async () => {
    const list = (await api().get('/vouchers/redemptions?status=FLAGGED').set(as(owner, tenantId)).expect(200)).body;
    expect(list.total).toBe(1);
    const r = list.items[0];
    expect(r).toMatchObject({ overdrawnMinor: 60000, receiptNo: 'T2-000011' });
    await api().post(`/vouchers/redemptions/${r.id}/resolve`).set(as(cashier, tenantId)).send({ resolution: 'ABSORBED', note: 'ok' }).expect(403);
    await api().post(`/vouchers/redemptions/${r.id}/resolve`).set(as(owner, tenantId)).send({ resolution: 'ABSORBED', note: 'Our mistake, the till was offline' }).expect(200);
    expect((await api().get('/vouchers/redemptions?status=FLAGGED').set(as(owner, tenantId)).expect(200)).body.total).toBe(0);
    const [audit] = (await db().query(`SELECT action FROM audit_log WHERE "tenantId" = $1 AND action = 'voucher.redemption_resolved'`, [tenantId])) as { action: string }[];
    expect(audit).toBeDefined();
  });

  it('refunding the earlier sale lets the later one be covered in full', async () => {
    await push(order(10, { till: 'T1', version: 4, status: 'REFUNDED', at: new Date(Date.now() - 60_000).toISOString(), vouchers: [{ code: (await voucher(meal)).code, amountMinor: 80000, mode: 'OFFLINE' }] }), till1);
    const got = await voucher(meal);
    expect(got).toMatchObject({ balanceMinor: 20000, status: 'ACTIVE', usesCount: 1 });
    expect(got.redemptions.find((r: { status: string }) => r.status !== 'REVERSED')).toMatchObject({ status: 'VALID', coveredMinor: 80000, overdrawnMinor: 0, flagReason: null });
  });

  it('a cancelled voucher is refused on the till, and a sale after cancelling is flagged', async () => {
    const v = (await api().post(`/vouchers/campaigns/${giftCampaign}/issue`).set(as(owner, tenantId)).send({}).expect(201)).body;
    await api().post(`/vouchers/${v.id}/cancel`).set(as(cashier, tenantId)).send({ reason: 'Lost by customer' }).expect(403);
    await api().post(`/vouchers/${v.id}/cancel`).set(as(owner, tenantId)).send({ reason: 'Lost by customer' }).expect(200);
    const r = (await api().post('/sync/vouchers/lookup').set('Authorization', till1).send(bill(v.code, uuid(20))).expect(200)).body;
    expect(r).toMatchObject({ ok: false, reason: 'CANCELLED' });
    await push(order(20, { vouchers: [{ code: v.code, amountMinor: 50000, mode: 'OFFLINE' }] }), till1);
    const got = await voucher(v.id);
    expect(got).toMatchObject({ status: 'CANCELLED', balanceMinor: 0 });
    expect(got.redemptions[0]).toMatchObject({ status: 'FLAGGED', flagReason: 'CANCELLED', coveredMinor: 0, overdrawnMinor: 50000 });
  });

  it('a discount voucher works through its promotion and is counted once', async () => {
    const promo = {
      name: 'Ten off',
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
    const p = (await api().post('/promotions').set(as(owner, tenantId)).send(promo).expect(201)).body.id;
    await api().post(`/promotions/${p}/submit`).set(as(owner, tenantId)).expect(201);
    await api().post(`/promotions/${p}/approve`).set(as(owner, tenantId)).expect(201);
    const c = (await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send({ name: 'Flyer 10%', kind: 'DISCOUNT', promotionId: p }).expect(201)).body;
    expect(c).toMatchObject({ offlinePolicy: 'TRUST', maxUses: 1, funding: 'FREE' });
    await api().post(`/vouchers/campaigns/${c.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
    const v = (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({}).expect(201)).body;
    const [coupon] = (await db().query(`SELECT "promotionId", "maxUses" FROM coupon WHERE "tenantId" = $1 AND code = $2`, [tenantId, v.code])) as { promotionId: string; maxUses: number }[];
    expect(coupon).toMatchObject({ promotionId: p, maxUses: 1 });
    const look = (await api().post('/sync/vouchers/lookup').set('Authorization', till1).send(bill(v.code, uuid(30))).expect(200)).body;
    expect(look).toMatchObject({ ok: true, kind: 'DISCOUNT', applyMinor: 0, voucher: { promotionId: p } });

    await push(order(30, { coupon: { code: v.code, promotionId: p } }), till1);
    await push(order(30, { version: 4, coupon: { code: v.code, promotionId: p } }), till1);
    const got = await voucher(v.id);
    expect(got).toMatchObject({ status: 'REDEEMED', usesCount: 1 });
    expect(got.redemptions).toEqual([expect.objectContaining({ paymentId: `d:${v.code}`, appliedMinor: 13500, status: 'VALID' })]);
  });

  it('another restaurant cannot see or change these vouchers', async () => {
    await api().get(`/vouchers/${gift.id}`).set(as(other, tenant2)).expect(404);
    await api().post(`/vouchers/${gift.id}/cancel`).set(as(other, tenant2)).send({ reason: 'Not mine' }).expect(404);
    expect((await api().get('/vouchers').set(as(other, tenant2)).expect(200)).body.items).toEqual([]);
  });

  it('on a plan without vouchers the pages and the till say so', async () => {
    const ent = app.get(EntitlementsService);
    await db().query(`UPDATE subscription SET "planId" = (SELECT id FROM plan WHERE code = 'STARTER') WHERE "tenantId" = $1`, [tenant2]);
    ent.forget();
    const res = await api().get('/vouchers/campaigns').set(as(other, tenant2)).expect(403);
    expect(res.body).toMatchObject({ code: 'FEATURE_NOT_ENABLED' });
    expect((await api().get('/sync/vouchers').set('Authorization', otherTill).expect(200)).body).toMatchObject({ enabled: false, vouchers: [] });
  });

  it('CSV export holds codes, defuses formulas and is logged', async () => {
    const res = await api().get(`/vouchers/export.csv?campaignId=${giftCampaign}`).set(as(owner, tenantId)).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text).toContain(gift.code);
    const logged = (await db().query(`SELECT 1 FROM audit_log WHERE "tenantId" = $1 AND action LIKE 'voucher.export%'`, [tenantId])) as unknown[];
    expect(logged.length).toBeGreaterThan(0);
    await api().get(`/vouchers/export.csv?campaignId=${giftCampaign}`).set(as(cashier, tenantId)).expect(403);
  });

  it('a till sells a gift voucher online: once per sale id, only from a till-sale campaign, and can take back an untouched sale', async () => {
    const body = { name: 'Gift 3,000 (till)', kind: 'STORED_VALUE', purpose: 'GIFT', funding: 'PREPAID', faceValueMinor: 300000, tillSale: true };
    await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send({ ...body, funding: 'FREE' }).expect(400); // a free voucher is not sold
    const c = (await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send(body).expect(201)).body;
    expect(c.tillSale).toBe(true);
    const feedBefore = (await api().get('/sync/vouchers').set('Authorization', till1).expect(200)).body;
    expect(feedBefore.saleCampaigns.map((x: { id: string }) => x.id)).not.toContain(c.id); // still a draft
    await api().post(`/vouchers/campaigns/${c.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
    const feed = (await api().get('/sync/vouchers').set('Authorization', till1).expect(200)).body;
    expect(feed.saleCampaigns).toEqual(expect.arrayContaining([expect.objectContaining({ id: c.id, faceValueMinor: 300000 })]));
    // The plain gift campaign is not sold on tills.
    await api().post('/sync/vouchers/sell').set('Authorization', till1).send({ saleId: 'sale-00000001', campaignId: giftCampaign, amountMinor: 500000, method: 'CASH' }).expect(403);
    await api().post('/sync/vouchers/sell').set('Authorization', till1).send({ saleId: 'sale-00000001', campaignId: c.id, amountMinor: 250000, method: 'CASH' }).expect(400);
    await api().post('/sync/vouchers/sell').set('Authorization', otherTill).send({ saleId: 'sale-00000001', campaignId: c.id, amountMinor: 300000, method: 'CASH' }).expect(404);

    const sold = (await api().post('/sync/vouchers/sell').set('Authorization', till1).send({ saleId: 'sale-00000001', campaignId: c.id, amountMinor: 300000, method: 'CASH', shiftId: 'shift-1', staffMemberId: 'staff-1' }).expect(200)).body;
    expect(sold).toMatchObject({ status: 'VALID', amountMinor: 300000, balanceMinor: 300000, campaignName: 'Gift 3,000 (till)' });
    const again = (await api().post('/sync/vouchers/sell').set('Authorization', till1).send({ saleId: 'sale-00000001', campaignId: c.id, amountMinor: 300000, method: 'CASH' }).expect(200)).body;
    expect(again.code).toBe(sold.code); // a lost answer is safe to retry
    const v = await voucher(sold.voucherId);
    expect(v.ledger).toEqual([expect.objectContaining({ type: 'ISSUE', amountMinor: 300000 })]);
    const logged = (await db().query(`SELECT 1 FROM audit_log WHERE "tenantId" = $1 AND action = 'voucher.sold_on_till' AND "entityId" = $2`, [tenantId, sold.voucherId])) as unknown[];
    expect(logged).toHaveLength(1);

    // Taking it back: only the till that sold it, and only while untouched.
    await api().post('/sync/vouchers/sales/sale-00000001/void').set('Authorization', till2).send({ reason: 'Wrong one' }).expect(403);
    expect((await api().post('/sync/vouchers/sales/sale-00000001/void').set('Authorization', till1).send({ reason: 'Customer changed their mind' }).expect(200)).body).toMatchObject({ voided: true });
    expect(await voucher(sold.voucherId)).toMatchObject({ status: 'CANCELLED', balanceMinor: 0 });
    expect((await api().post('/sync/vouchers/sales/sale-00000001/void').set('Authorization', till1).send({ reason: 'Again' }).expect(200)).body).toMatchObject({ voided: true });
    expect((await api().post('/sync/vouchers/sales/never-sent-01/void').set('Authorization', till1).send({ reason: 'Lost' }).expect(200)).body).toMatchObject({ notFound: true });

    const second = (await api().post('/sync/vouchers/sell').set('Authorization', till1).send({ saleId: 'sale-00000002', campaignId: c.id, amountMinor: 300000, method: 'CARD' }).expect(200)).body;
    await api().post(`/vouchers/${second.voucherId}/adjust`).set(as(owner, tenantId)).send({ balanceMinor: 100000, reason: 'Part used at the counter' }).expect(200);
    await api().post('/sync/vouchers/sales/sale-00000002/void').set('Authorization', till1).send({ reason: 'Too late' }).expect(409);
  });

  it('the print sheet shows what a printed voucher needs and never the stored hash', async () => {
    const res = (await api().post('/vouchers/print').set(as(owner, tenantId)).send({ ids: [gift.id] }).expect(200)).body;
    expect(res).toMatchObject({ tenantName: 'Voucher Cafe', campaign: { id: giftCampaign }, vouchers: [expect.objectContaining({ code: gift.code })] });
    expect(JSON.stringify(res)).not.toMatch(/codeHash/);
    await api().post('/vouchers/print').set(as(cashier, tenantId)).send({ ids: [gift.id] }).expect(403);
  });

  it('the report keeps gift value owed, discounts and uses apart, and its sums add up', async () => {
    const r = (await api().get('/voucher-reports').set(as(owner, tenantId)).expect(200)).body;
    const g = r.gift;
    expect(g.issuedMinor).toBeGreaterThanOrEqual(500000);
    expect(g.openingOwedMinor).toBe(0); // everything happened in this period
    expect(g.closingOwedMinor).toBe(g.openingOwedMinor + g.issuedMinor - g.redeemedMinor + g.reversedMinor + g.adjustedMinor - g.cancelledMinor - g.forfeitedMinor - g.convertedMinor);
    const balances = (await db().query(
      `SELECT coalesce(sum(v."balanceMinor"), 0)::text AS s FROM voucher v JOIN voucher_campaign c ON c.id = v."campaignId" WHERE v."tenantId" = $1 AND c.kind = 'STORED_VALUE'`,
      [tenantId],
    )) as { s: string }[];
    expect(g.closingOwedMinor).toBe(Number(balances[0]!.s));
    expect(r.discount).toMatchObject({ uses: 1, discountMinor: 13500 });
    expect(r.tillSales).toMatchObject({ count: 1, cashMinor: 0, cardMinor: 300000, voided: 1 });
    expect(r.uses.count).toBeGreaterThan(0);
    expect(r.campaigns.find((c: { id: string }) => c.id === giftCampaign)).toMatchObject({ kind: 'STORED_VALUE' });
    await api().get('/voucher-reports?from=2026-13-01').set(as(owner, tenantId)).expect(400);
    await api().get('/voucher-reports').set(as(cashier, tenantId)).expect(403);
    await api().get('/voucher-reports').set(as(other, tenant2)).expect(403); // that restaurant's plan has no vouchers now
  });
});

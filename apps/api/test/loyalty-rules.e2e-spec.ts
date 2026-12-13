/**
 * Loyalty v2, stage 1: earn settings, bonus rules (double points, birthday)
 * and points expiry, on orders synced from a till. Each bonus is its own
 * ledger line, a refund takes every line back, a birthday bonus is given once
 * a year, and expiry takes only old unused points, once. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import { PromotionsModule } from '../src/promotions/promotions.module.js';
import { LoyaltyModule } from '../src/loyalty/loyalty.module.js';
import { LoyaltyService } from '../src/loyalty/loyalty.service.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { SyncModule } from '../src/sync/sync.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `lr-key-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const uuid = (n: number) => `01938a6e-0000-7000-8000-${String(710000000000 + n)}`;

runE2e('Loyalty v2: rules and expiry (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let rivalTenant: string;
  let till: string;
  let rice: string;
  let rivalProduct: string;
  let customerId: string;

  const api = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);
  const today = new Date().toISOString().slice(0, 10);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();

  /** A paid order for the customer: one fried rice at LKR 1,350 including tax (13 points at LKR 100 a point). */
  const order = (n: number, status: PosOrder['status'] = 'PAID', version = 3): PosOrder => {
    const id = uuid(n);
    const at = new Date().toISOString();
    const base: PosOrder = {
      id,
      receiptNo: `T1-${String(n).padStart(6, '0')}`,
      status,
      channel: 'TAKEAWAY',
      tableLabel: null,
      guests: null,
      customerId,
      customerName: 'Ruwani Perera',
      customerPhone: '0775556677',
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
      version,
      voidReason: null,
      payments: [],
      paidAt: at,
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
      promotions: null,
      loyalty: null,
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
  };
  const push = async (o: PosOrder) => {
    const events: SyncPushEvent[] = [{ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);
    expect(res.body.results[0]).toMatchObject({ status: 'APPLIED' });
  };
  const account = async () => (await api().get(`/customers/${customerId}/loyalty`).set(as(owner, tenantId)).expect(200)).body;
  const program = {
    enabled: true,
    spendPerPointMinor: 10000,
    pointValueMinor: 100,
    minRedeemPoints: 10,
    maxRedeemBp: 5000,
    tiers: [],
  };
  const rule = (over: Record<string, unknown>) => ({
    name: 'Rule',
    kind: 'FIXED_BONUS',
    multiplierBp: null,
    bonusPoints: 10,
    productIds: [],
    categoryIds: [],
    branchIds: [],
    tierKeys: [],
    startsOn: null,
    endsOn: null,
    days: [],
    windowDays: null,
    minSpendMinor: 0,
    ...over,
  });

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, CustomersModule, PromotionsModule, LoyaltyModule, SyncModule]);
    owner = await makeUser(app, 'lr-owner@example.com');
    cashier = await makeUser(app, 'lr-cashier@example.com');
    rival = await makeUser(app, 'lr-rival@example.com');
    const t = await setUpTenant(app, owner, 'Rules Cafe', 'RC1');
    tenantId = t.tenantId;
    till = await pairTerminal(app, owner, tenantId, t.branchId, 'T1');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    const category = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ name: 'Fried rice', priceMinor: 135000, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', categoryId: category }).expect(201)).body.id;
    customerId = (await api().post('/customers').set(as(owner, tenantId)).send({ name: 'Ruwani Perera', phone: '0775556677' }).expect(201)).body.id;

    const r = await setUpTenant(app, rival, 'Rival Cafe', 'RV1');
    rivalTenant = r.tenantId;
    const rivalCat = (await api().post('/menu/categories').set(as(rival, rivalTenant)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    rivalProduct = (await api().post('/menu/products').set(as(rival, rivalTenant)).send({ name: 'Rival rice', priceMinor: 100000, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', categoryId: rivalCat }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('keeps the stage 10 behaviour by default and saves the new settings', async () => {
    const saved = (await api().put('/loyalty').set(as(owner, tenantId)).send(program).expect(200)).body;
    expect(saved).toMatchObject({ includeTax: true, excludeVoucherPaid: true, combine: 'HIGHEST', maxBonusPerOrder: null, expiryMonths: null });
    await api().put('/loyalty').set(as(owner, tenantId)).send({ ...program, expiryMonths: 0 }).expect(400);
    await api().put('/loyalty').set(as(cashier, tenantId)).send(program).expect(403);
    await push(order(1));
    expect((await account()).points).toBe(13);
  });

  it('bonus rules need the Advanced loyalty module, which the Professional trial does not have', async () => {
    const refused = await api().post('/loyalty/rules').set(as(owner, tenantId)).send(rule({})).expect(403);
    expect(refused.body).toMatchObject({ code: 'FEATURE_NOT_ENABLED' });
    // Rules can still be listed (an empty list), so the page can explain the module.
    expect((await api().get('/loyalty/rules').set(as(owner, tenantId)).expect(200)).body).toEqual([]);
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'loyalty.advanced_rewards', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
  });

  it('lets only managers create rules, checks them, and refuses another restaurant\'s items', async () => {
    await api().post('/loyalty/rules').set(as(cashier, tenantId)).send(rule({})).expect(403);
    await api().post('/loyalty/rules').set(as(owner, tenantId)).send(rule({ kind: 'PRODUCT_BONUS' })).expect(400);
    await api().post('/loyalty/rules').set(as(owner, tenantId)).send(rule({ kind: 'PRODUCT_BONUS', productIds: [rivalProduct] })).expect(400);
    await api().post('/loyalty/rules').set(as(owner, tenantId)).send(rule({ kind: 'MULTIPLIER', multiplierBp: 10000, bonusPoints: null })).expect(400);
    // The rival restaurant never sees this restaurant's rules.
    expect((await api().get('/loyalty/rules').set(as(rival, rivalTenant)).expect(200)).body).toEqual([]);
  });

  it('double points today doubles the points, as its own ledger line', async () => {
    const double = (await api().post('/loyalty/rules').set(as(owner, tenantId)).send(rule({ name: 'Double points', kind: 'MULTIPLIER', multiplierBp: 20000, bonusPoints: null, days: [weekday] })).expect(201)).body;
    expect(double).toMatchObject({ kind: 'MULTIPLIER', multiplierBp: 20000, bonusPoints: null, active: true });
    await push(order(2));
    const a = await account();
    expect(a.points).toBe(13 + 26);
    expect(a.history.find((h: { note: string | null }) => h.note === 'Bonus: Double points')).toMatchObject({ kind: 'EARN', points: 13 });
    // The same order sent again gives nothing more.
    await push({ ...order(2), version: 4 });
    expect((await account()).points).toBe(39);
  });

  it('gives a birthday bonus once a year, adds bonuses when set to ADD, and a refund takes every line back', async () => {
    await api().patch(`/customers/${customerId}`).set(as(owner, tenantId)).send({ dateOfBirth: `1990-${today.slice(5)}` }).expect(200);
    await api().put('/loyalty').set(as(owner, tenantId)).send({ ...program, combine: 'ADD' }).expect(200);
    await api().post('/loyalty/rules').set(as(owner, tenantId)).send(rule({ name: 'Birthday', kind: 'BIRTHDAY', bonusPoints: 50, windowDays: 3 })).expect(201);

    await push(order(3));
    expect((await account()).points).toBe(39 + 13 + 13 + 50);
    await push(order(4));
    expect((await account()).points).toBe(115 + 26); // no second birthday bonus

    await push(order(3, 'REFUNDED', 5));
    const a = await account();
    expect(a.points).toBe(141 - 76);
    const reversals = a.history.filter((h: { kind: string }) => h.kind === 'REVERSE');
    expect(reversals.map((h: { points: number }) => h.points).sort((x: number, y: number) => x - y)).toEqual([-50, -13, -13]);
  });

  it('expires only points older than the setting, oldest first, and only once', async () => {
    const before = (await account()).points; // 65
    await api().put('/loyalty').set(as(owner, tenantId)).send({ ...program, expiryMonths: 1 }).expect(200);
    // Make the first order's 13 points two months old.
    await db().query(`UPDATE loyalty_transaction SET "createdAt" = now() - interval '62 days' WHERE "tenantId" = $1 AND key = $2`, [tenantId, `order:${(await db().query(`SELECT id FROM sales_order WHERE "tenantId" = $1 AND "posOrderId" = $2`, [tenantId, uuid(1)]))[0].id}:earn`]);
    const service = app.get(LoyaltyService);
    expect(await service.expireTenant(tenantId)).toBe(13);
    expect(await service.expireTenant(tenantId)).toBe(0);
    const a = await account();
    expect(a.points).toBe(before - 13);
    expect(a.lifetimeExpired).toBe(13);
    expect(a.history[0]).toMatchObject({ kind: 'EXPIRE', points: -13 });
  });

  it('archives a rule instead of deleting it', async () => {
    const rules = (await api().get('/loyalty/rules').set(as(owner, tenantId)).expect(200)).body as { id: string }[];
    await api().delete(`/loyalty/rules/${rules[0]!.id}`).set(as(rival, rivalTenant)).expect(404);
    await api().delete(`/loyalty/rules/${rules[0]!.id}`).set(as(owner, tenantId)).expect(204);
    expect((await api().get('/loyalty/rules').set(as(owner, tenantId)).expect(200)).body).toHaveLength(rules.length - 1);
    const [{ n }] = await db().query(`SELECT count(*)::int AS n FROM loyalty_rule WHERE id = $1 AND "archivedAt" IS NOT NULL`, [rules[0]!.id]);
    expect(n).toBe(1);
  });

  it('when the module is suspended, rules stop giving bonuses but base points still count', async () => {
    await api().post('/loyalty/rules').set(as(owner, tenantId)).send(rule({ name: 'Triple', kind: 'MULTIPLIER', multiplierBp: 30000, bonusPoints: null })).expect(201);
    const ent = app.get(EntitlementsService);
    await ent.changeTenantFeature(owner.id, tenantId, 'loyalty.advanced_rewards', { status: 'SUSPENDED', note: 'e2e' });
    const before = (await account()).points;
    await push(order(20));
    expect((await account()).points).toBe(before + 13);
    await api().post('/loyalty/rules').set(as(owner, tenantId)).send(rule({})).expect(403);
  });

  it('a large manual change waits for a second person; small ones apply at once; nobody can take more than the balance', async () => {
    const manager = await makeUser(app, 'lr-manager@example.com');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Nadeesha', role: 'MANAGER', userEmail: manager.email }).expect(201);
    await api().put('/loyalty').set(as(owner, tenantId)).send({ ...program, adjustApprovalPoints: 500 }).expect(200);
    const start = (await account()).points;

    await api().post(`/customers/${customerId}/loyalty/adjust`).set(as(owner, tenantId)).send({ points: 100, reason: 'Birthday cake mix-up', reasonCode: 'GOODWILL' }).expect(201);
    expect((await account()).points).toBe(start + 100);

    const asked = (await api().post(`/customers/${customerId}/loyalty/adjust`).set(as(owner, tenantId)).send({ points: 600, reason: 'Old card points', reasonCode: 'MIGRATION' }).expect(201)).body;
    expect(asked.pendingAdjustment).toMatchObject({ points: 600, status: 'PENDING' });
    expect((await account()).points).toBe(start + 100);
    const queue = (await api().get('/loyalty/adjustments').set(as(manager, tenantId)).expect(200)).body;
    expect(queue).toEqual([expect.objectContaining({ id: asked.pendingAdjustment.id, customerName: 'Ruwani Perera', points: 600, reasonCode: 'MIGRATION' })]);

    await api().post(`/loyalty/adjustments/${asked.pendingAdjustment.id}/decide`).set(as(owner, tenantId)).send({ approve: true }).expect(403);
    await api().post(`/loyalty/adjustments/${asked.pendingAdjustment.id}/decide`).set(as(cashier, tenantId)).send({ approve: true }).expect(403);
    await api().post(`/loyalty/adjustments/${asked.pendingAdjustment.id}/decide`).set(as(rival, rivalTenant)).send({ approve: true }).expect(404);
    await api().post(`/loyalty/adjustments/${asked.pendingAdjustment.id}/decide`).set(as(manager, tenantId)).send({ approve: true, note: 'Checked the old card' }).expect(201);
    await api().post(`/loyalty/adjustments/${asked.pendingAdjustment.id}/decide`).set(as(manager, tenantId)).send({ approve: true }).expect(409);
    const a = await account();
    expect(a.points).toBe(start + 700);
    expect(a.history[0]).toMatchObject({ kind: 'ADJUST', points: 600, note: 'Moved from old system: Old card points' });

    const take = (await api().post(`/customers/${customerId}/loyalty/adjust`).set(as(owner, tenantId)).send({ points: -500, reason: 'Wrong customer' }).expect(201)).body;
    await api().post(`/loyalty/adjustments/${take.pendingAdjustment.id}/decide`).set(as(manager, tenantId)).send({ approve: false, note: 'It was the right customer' }).expect(201);
    expect((await account()).points).toBe(start + 700);
    expect((await api().get('/loyalty/adjustments?status=REJECTED').set(as(owner, tenantId)).expect(200)).body).toEqual([expect.objectContaining({ decisionNote: 'It was the right customer' })]);

    await api().post(`/customers/${customerId}/loyalty/adjust`).set(as(owner, tenantId)).send({ points: -(start + 701), reason: 'Too much' }).expect(400);
  });
  it('rewards catalogue: needs Advanced loyalty, checks the item, reaches the till, and a reward on a synced order takes its points', async () => {
    const reward = { name: 'Free fried rice', kind: 'FREE_ITEM', pointsCost: 200, productId: rice };
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'loyalty.advanced_rewards', { status: 'SUSPENDED', source: 'GRANT', note: 'e2e' });
    await api().post('/loyalty/rewards').set(as(owner, tenantId)).send(reward).expect(403);
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'loyalty.advanced_rewards', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });

    await api().post('/loyalty/rewards').set(as(cashier, tenantId)).send(reward).expect(403);
    await api().post('/loyalty/rewards').set(as(owner, tenantId)).send({ ...reward, productId: rivalProduct }).expect(400);
    await api().post('/loyalty/rewards').set(as(owner, tenantId)).send({ name: 'Money off', kind: 'AMOUNT_OFF', pointsCost: 100 }).expect(400);
    const made = (await api().post('/loyalty/rewards').set(as(owner, tenantId)).send(reward).expect(201)).body;
    const off = (await api().post('/loyalty/rewards').set(as(owner, tenantId)).send({ name: 'LKR 500 off', kind: 'AMOUNT_OFF', pointsCost: 400, amountMinor: 50000, tierKeys: ['gold'] }).expect(201)).body;
    expect(off).toMatchObject({ tierKeys: ['GOLD'], productId: null });
    expect((await api().get('/loyalty/rewards').set(as(rival, rivalTenant)).expect(200)).body).toEqual([]);
    await api().patch(`/loyalty/rewards/${made.id}`).set(as(rival, rivalTenant)).send(reward).expect(403); // no module there
    await api().delete(`/loyalty/rewards/${made.id}`).set(as(rival, rivalTenant)).expect(404);

    const feed = (await api().get('/sync/promotions').set('Authorization', till).expect(200)).body as { loyalty: { rewards?: { id: string }[] } };
    expect(feed.loyalty.rewards?.map((r) => r.id)).toEqual([made.id, off.id]);

    // The till sends an order that used the reward: 200 points go, with the reward's name on the ledger line.
    const before = (await account()).points as number;
    const o = order(70);
    const used = { ...o, loyalty: { customerId, points: 200, pointValueMinor: 100, amountMinor: 135000, rewardId: made.id, rewardName: 'Free fried rice' } };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(used) as OrderInput);
    await push({ ...used, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor });
    const after = await account();
    expect(after.points).toBe(before - 200);
    expect(after.history).toEqual(expect.arrayContaining([expect.objectContaining({ points: -200, note: 'Reward: Free fried rice' })]));

    await api().delete(`/loyalty/rewards/${off.id}`).set(as(owner, tenantId)).expect(204);
    expect((await api().get('/loyalty/rewards').set(as(owner, tenantId)).expect(200)).body.map((x: { id: string }) => x.id)).toEqual([made.id]);
  });
  it('voucher balance to points: needs the module and a rate, only gift or general vouchers, once, with a line on both ledgers', async () => {
    const convert = (code: string, dryRun = false) => api().post(`/customers/${customerId}/loyalty/convert-voucher`).set(as(owner, tenantId)).send({ code, dryRun });
    const ent = app.get(EntitlementsService);
    await convert('GIFT-NOPE').expect(403); // Enterprise module, not on the Professional trial
    await ent.changeTenantFeature(owner.id, tenantId, 'loyalty.voucher_conversion', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    await ent.changeTenantFeature(owner.id, tenantId, 'voucher.basic', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    await convert('GIFT-NOPE').expect(400); // no rate set yet
    await api().put('/loyalty').set(as(owner, tenantId)).send({ ...program, voucherConvertBp: 50 }).expect(400);
    await api().put('/loyalty').set(as(owner, tenantId)).send({ ...program, voucherConvertBp: 12000 }).expect(200);

    const campaign = async (body: Record<string, unknown>) => {
      const c = (await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send({ faceValueMinor: 50050, offlinePolicy: 'LIMITED', offlineLimitMinor: 10000, ...body }).expect(201)).body;
      await api().post(`/vouchers/campaigns/${c.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
      return (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({ issuedTo: 'Ruwani' }).expect(201)).body as { id: string; code: string };
    };
    const gift = await campaign({ name: 'Gift', kind: 'STORED_VALUE', purpose: 'GIFT', funding: 'PREPAID', codePrefix: 'gift' });
    const staff = await campaign({ name: 'Company lunch', kind: 'STORED_VALUE' });
    // Company money: made a company campaign directly (setting up an agreement is the voucher tests' job).
    await db().query(`UPDATE voucher_campaign SET purpose = 'CORPORATE' WHERE id = (SELECT "campaignId" FROM voucher WHERE id = $1)`, [staff.id]);

    await convert(staff.code).expect(400);
    await convert('GIFT-NOPE').expect(404);
    await api().post(`/customers/${customerId}/loyalty/convert-voucher`).set(as(cashier, tenantId)).send({ code: gift.code }).expect(403);
    // LKR 500.50 at 120% = LKR 600.60, at LKR 1 a point = 600 points (rounded down).
    const before = (await account()).points as number;
    expect((await convert(gift.code, true).expect(201)).body).toMatchObject({ done: false, balanceMinor: 50050, points: 600 });
    expect((await account()).points).toBe(before);
    expect((await convert(gift.code.toLowerCase()).expect(201)).body).toMatchObject({ done: true, points: 600, balanceAfter: before + 600 });
    const after = await account();
    expect(after.points).toBe(before + 600);
    expect(after.history[0]).toMatchObject({ kind: 'CONVERT', points: 600 });
    const v = (await api().get(`/vouchers/${gift.id}`).set(as(owner, tenantId)).expect(200)).body;
    expect(v).toMatchObject({ balanceMinor: 0, customerId });
    expect(v.ledger).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'CONVERT', amountMinor: -50050, balanceAfterMinor: 0 })]));
    await convert(gift.code).expect(409); // only once
  });
});

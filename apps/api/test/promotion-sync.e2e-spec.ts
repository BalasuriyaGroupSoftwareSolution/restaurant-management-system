/**
 * Promotions, stage 7: tills download approved promotions, and the cloud
 * checks the promotions on synced orders, counts redemptions once, flags
 * what does not add up, and gives them back on a refund. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type OrderPromotions, type PosOrder, type PosOrderLine, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import type { PromotionFeed } from '@dineflow/promotion-core';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { PromotionsModule } from '../src/promotions/promotions.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `promo-key-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const uuid = (n: number) => `01938a6e-0000-7000-8000-${String(900000000000 + n)}`;

runE2e('Promotions on synced till orders (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let tenantId: string;
  let branchId: string;
  let till: string;
  let promoId: string;
  const product: Record<string, string> = {};

  const api = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);

  const line = (id: string, productId: string, name: string, quantity: number, unitPriceMinor: number, extra: Partial<PosOrderLine> = {}): PosOrderLine => ({
    id,
    position: 1,
    productId,
    variantId: null,
    name,
    variantName: null,
    modifiers: [],
    quantity,
    unitPriceMinor,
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
    ...extra,
  });

  /** A paid till order: 2 (or `rice`) fried rice and a soup the till gave free, with totals from the real pack. */
  const paidOrder = (n: number, opts: { rice?: number; version?: number; status?: PosOrder['status']; soupDiscount?: number; promoVersion?: number } = {}): PosOrder => {
    const id = uuid(n);
    const soupDiscount = opts.soupDiscount ?? 60000;
    const promotions: OrderPromotions = {
      applied: [{ promotionId: promoId, version: opts.promoVersion ?? 1, name: 'Free soup', type: 'FREE_PRODUCT', discountMinor: soupDiscount, orderDiscountMinor: 0, freeUnits: 1, times: 1, couponCode: null, lines: [{ lineId: `${id.slice(0, -2)}s1`, units: 1, discountMinor: soupDiscount }] }],
      skipped: [],
      orderDiscountMinor: 0,
      totalDiscountMinor: soupDiscount,
      date: '2026-12-04',
      time: '10:30',
      weekday: 5,
      couponCodes: [],
      excluded: [],
      paused: null,
    };
    const base: PosOrder = {
      id,
      receiptNo: `T1-${String(n).padStart(6, '0')}`,
      status: opts.status ?? 'PAID',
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
      businessDate: '2026-12-04',
      openedBy: 'staff0000001',
      openedAt: '2026-12-04T05:00:00.000Z',
      updatedAt: '2026-12-04T05:00:00.000Z',
      version: opts.version ?? 3,
      voidReason: null,
      payments: [],
      paidAt: '2026-12-04T05:01:00.000Z',
      shiftId: null,
      kitchenTickets: [],
      lines: [line(`${id.slice(0, -2)}r1`, product.rice!, 'Fried rice', opts.rice ?? 2, 135000), line(`${id.slice(0, -2)}s1`, product.soup!, 'Soup', 1, 60000, { rewardOf: promoId, promoDiscountMinor: soupDiscount })],
      promotions,
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
  };

  const push = async (o: PosOrder) => {
    const events: SyncPushEvent[] = [{ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);
    expect(res.body.results[0].status).toBe('APPLIED');
  };
  const checked = async (n: number) =>
    ((await db().query(`SELECT "promoCheck", "promoCheckDetail", "taxCheck" FROM sales_order WHERE "tenantId" = $1 AND "posOrderId" = $2`, [tenantId, uuid(n)])) as { promoCheck: string; promoCheckDetail: Record<string, unknown>; taxCheck: string }[])[0]!;
  const redemptions = async (n: number) =>
    (await db().query(
      `SELECT r.status, r."discountMinor", r."freeUnits", r.note FROM promotion_redemption r JOIN sales_order o ON o.id = r."salesOrderId" WHERE o."tenantId" = $1 AND o."posOrderId" = $2`,
      [tenantId, uuid(n)],
    )) as { status: string; discountMinor: string; freeUnits: number; note: string | null }[];
  const feed = async () => (await api().get('/sync/promotions').set('Authorization', till).expect(200)).body as PromotionFeed;

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, PromotionsModule, SyncModule]);
    owner = await makeUser(app, 'promo-sync-owner@example.com');
    const t = await setUpTenant(app, owner, 'Promo Sync Cafe', 'PS1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    const category = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    const item = { taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', categoryId: category };
    product.rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ ...item, name: 'Fried rice', priceMinor: 135000 }).expect(201)).body.id;
    product.soup = (await api().post('/menu/products').set(as(owner, tenantId)).send({ ...item, name: 'Soup', priceMinor: 60000 }).expect(201)).body.id;
    const created = await api()
      .post('/promotions')
      .set(as(owner, tenantId))
      .send({
        name: 'Free soup',
        description: null,
        type: 'FREE_PRODUCT',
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
        maxRedemptions: 2,
        maxPerCustomer: null,
        budgetMinor: null,
        reward: { kind: 'BUY_GET', buy: [{ productId: product.rice }], buyQuantity: 2, get: [{ productId: product.soup }], getQuantity: 1, percentBp: 10000, addAutomatically: true },
      })
      .expect(201);
    promoId = created.body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('sends a till only approved, active promotions, with their usage', async () => {
    expect((await feed()).promotions).toEqual([]);
    await api().post(`/promotions/${promoId}/submit`).set(as(owner, tenantId)).expect(201);
    expect((await feed()).promotions).toEqual([]);
    await api().post(`/promotions/${promoId}/approve`).set(as(owner, tenantId)).expect(201);
    const f = await feed();
    expect(f.promotions).toEqual([expect.objectContaining({ id: promoId, version: 1, name: 'Free soup', maxRedemptions: 2 })]);
    expect(f.usage).toEqual({});
    await api().get('/sync/promotions').expect(401);
  });

  it('checks a paid order with the same engine and counts the redemption once', async () => {
    const o = paidOrder(1);
    await push(o);
    await push({ ...o, version: o.version + 1, updatedAt: '2026-12-04T05:02:00.000Z' }); // a newer copy of the same order
    expect(await checked(1)).toMatchObject({ promoCheck: 'OK', taxCheck: 'OK' });
    expect(await redemptions(1)).toEqual([expect.objectContaining({ status: 'VALID', discountMinor: '60000', freeUnits: 1, note: null })]);
    expect((await feed()).usage[promoId]).toEqual({ total: 1, discountMinor: 60000 });
    const list = (await api().get('/promotions').query({ status: 'ALL' }).set(as(owner, tenantId)).expect(200)).body.items as { id: string; usage: { redemptions: number; discountMinor: number } }[];
    expect(list.find((p) => p.id === promoId)?.usage).toEqual({ redemptions: 1, discountMinor: 60000 });
  });

  it('flags an order whose promotion discount the cloud cannot repeat, without refusing the sale', async () => {
    await push(paidOrder(2, { rice: 1 })); // free soup with only one fried rice
    const c = await checked(2);
    expect(c.promoCheck).toBe('MISMATCH');
    expect(c.promoCheckDetail).toMatchObject({ tillDiscountMinor: 60000, cloudDiscountMinor: 0 });
    expect(await redemptions(2)).toEqual([expect.objectContaining({ status: 'FLAGGED', note: 'The cloud worked out a different discount' })]);
    expect((await feed()).usage[promoId]?.total).toBe(1); // flagged ones are not counted
  });

  it('cannot check a version it never approved', async () => {
    await push(paidOrder(3, { promoVersion: 7 }));
    expect((await checked(3)).promoCheck).toBe('NOT_CHECKED');
    expect(await redemptions(3)).toEqual([expect.objectContaining({ status: 'FLAGGED', note: 'Version not known to the cloud' })]);
  });

  it('flags uses past the limit that an offline till could not know about', async () => {
    await push(paidOrder(4));
    await push(paidOrder(5)); // limit is 2: orders 1 and 4 count
    expect(await redemptions(4)).toEqual([expect.objectContaining({ status: 'VALID' })]);
    expect(await redemptions(5)).toEqual([expect.objectContaining({ status: 'FLAGGED', note: 'Used more times than allowed (till was offline)' })]);
  });

  it('gives a redemption back when the order is refunded', async () => {
    const o = paidOrder(1, { version: 9, status: 'REFUNDED' });
    await push(o);
    expect(await redemptions(1)).toEqual([expect.objectContaining({ status: 'REVERSED', note: 'Order refunded' })]);
    expect((await feed()).usage[promoId]?.total).toBe(1);
  });

  it('stops sending a paused promotion to tills', async () => {
    await api().post(`/promotions/${promoId}/pause`).set(as(owner, tenantId)).expect(201);
    expect((await feed()).promotions).toEqual([]);
  });
});

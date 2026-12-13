/**
 * Stage 7: tills upload their orders (POST /sync/push) against a real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type PosOrder, type PosShift, type SyncPushEvent, type SyncPushResponse } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let keySeq = 0;
const key = () => `key-${process.pid}-${++keySeq}-${Math.random().toString(36).slice(2, 8)}`;

/** An order as a till would send it, with totals from the real Sri Lanka pack. */
function order(id: string, receiptNo: string, version: number, quantity = 1, status: PosOrder['status'] = 'OPEN'): PosOrder {
  const base: PosOrder = {
    id,
    receiptNo,
    status,
    channel: 'TAKEAWAY',
    tableLabel: null,
    guests: null,
    customerName: 'Saman',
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
    version,
    voidReason: null,
    payments: [],
    paidAt: null,
    shiftId: null,
    kitchenTickets: [],
    lines: [
      {
        id: `${id.slice(0, -3)}L01`,
        position: 1,
        productId: 'prod00000001',
        variantId: null,
        name: 'Biryani',
        variantName: null,
        modifiers: [],
        quantity,
        unitPriceMinor: 180000,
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
  return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor };
}

const event = (o: PosOrder, type = 'order.updated'): SyncPushEvent => ({
  idempotencyKey: key(),
  type,
  aggregateId: o.id,
  payload: o,
  createdAt: o.updatedAt,
});

runE2e('Stage 7: tills upload orders (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let till1: string;
  let till2: string;

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule]);
    owner = await makeUser(app, 'push-owner@example.com');
    rival = await makeUser(app, 'push-rival@example.com');
    const t = await setUpTenant(app, owner, 'Push Cafe', 'PC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till1 = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    till2 = await pairTerminal(app, owner, tenantId, branchId, 'T2');
  });

  afterAll(async () => {
    await app?.close();
  });

  const push = async (device: string, events: SyncPushEvent[], status = 200) =>
    (await request(app.getHttpServer()).post('/sync/push').set('Authorization', device).send({ events }).expect(status)).body as SyncPushResponse;
  const statuses = (r: SyncPushResponse) => r.results.map((x) => x.status);
  const count = async (table: string) =>
    Number((await app.get(DataSource).query(`SELECT count(*) AS n FROM ${table} WHERE "tenantId" = $1`, [tenantId]))[0].n);
  const dashboard = async () =>
    (await request(app.getHttpServer()).get(`/branches/${branchId}/orders`).query({ date: '2026-12-04' }).set(as(owner, tenantId)).expect(200)).body as {
      posOrderId: string;
      version: number;
      status: string;
      totalMinor: number;
      taxCheck: string;
    }[];

  it('applies a till order once, and ignores the same events sent again', async () => {
    const id = '01938a6e-0000-7000-8000-000000000001';
    const events = [event(order(id, 'T1-000001', 1), 'order.created'), event(order(id, 'T1-000001', 2, 2)), event(order(id, 'T1-000001', 3, 2, 'SENT_TO_KITCHEN'))];
    const first = await push(till1, events);
    expect(statuses(first)).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
    const before = { events: await count('sync_event'), orders: await count('sales_order') };

    // The till did not hear the answer (network cut) and sends it all again.
    expect(statuses(await push(till1, events))).toEqual(['DUPLICATE', 'DUPLICATE', 'DUPLICATE']);
    expect({ events: await count('sync_event'), orders: await count('sales_order') }).toEqual(before);

    const row = (await dashboard()).find((o) => o.posOrderId === id);
    expect(row).toMatchObject({ version: 3, status: 'SENT_TO_KITCHEN', totalMinor: 360000, taxCheck: 'OK' });
  });

  it('never lets an older change overwrite a newer one', async () => {
    const id = '01938a6e-0000-7000-8000-000000000002';
    expect(statuses(await push(till1, [event(order(id, 'T1-000002', 5, 3))]))).toEqual(['APPLIED']);
    expect(statuses(await push(till1, [event(order(id, 'T1-000002', 4, 1))]))).toEqual(['STALE']);
    expect((await dashboard()).find((o) => o.posOrderId === id)).toMatchObject({ version: 5, totalMinor: 540000 });
  });

  it('applies each event exactly once when the same batch arrives twice at the same time', async () => {
    const id = '01938a6e-0000-7000-8000-000000000003';
    const events = [1, 2, 3, 4].map((v) => event(order(id, 'T1-000003', v, v)));
    const [a, b] = await Promise.all([push(till1, events), push(till1, events)]);
    for (let i = 0; i < events.length; i++) {
      expect([a.results[i]!.status, b.results[i]!.status].filter((s) => s !== 'DUPLICATE')).toHaveLength(1);
    }
    expect((await dashboard()).filter((o) => o.posOrderId === id)).toEqual([expect.objectContaining({ version: 4, totalMinor: 720000 })]);
  });

  it('keeps a refused event in the log and says why', async () => {
    const wrongTill = order('01938a6e-0000-7000-8000-000000000004', 'T9-000001', 1);
    const broken = { ...order('01938a6e-0000-7000-8000-000000000005', 'T1-000005', 1), lines: 'nope' } as unknown as PosOrder;
    const before = await count('sync_event');
    const r = await push(till1, [event(wrongTill), event(broken), { ...event(order('x', 'T1-000006', 1)), aggregateId: 'other' }]);
    expect(statuses(r)).toEqual(['REJECTED', 'REJECTED', 'REJECTED']);
    expect(r.results[0]!.error).toMatch(/not numbered by till T1/);
    expect(r.results[1]!.error).toMatch(/lines/);
    expect(r.results[2]!.error).toMatch(/aggregateId/);
    expect(await count('sync_event')).toBe(before + 3);

    // Till 2 cannot change till 1's order.
    const theirs = order('01938a6e-0000-7000-8000-000000000001', 'T2-000001', 9);
    expect((await push(till2, [event(theirs)])).results[0]).toMatchObject({ status: 'REJECTED', error: 'This order belongs to another till' });
  });

  it('keeps a sale whose totals differ from the cloud, and flags it', async () => {
    const id = '01938a6e-0000-7000-8000-000000000007';
    const tampered = { ...order(id, 'T1-000007', 1), taxMinor: 1, netMinor: 179999 };
    expect(statuses(await push(till1, [event(tampered)]))).toEqual(['APPLIED']);
    expect((await dashboard()).find((o) => o.posOrderId === id)).toMatchObject({ taxCheck: 'MISMATCH' });
  });

  it('tells a restored till the last receipt number the cloud has from it', async () => {
    const res = await request(app.getHttpServer()).get('/sync/state').set('Authorization', till1).expect(200);
    expect(res.body).toEqual({ lastReceiptSeq: 7 });
    const res2 = await request(app.getHttpServer()).get('/sync/state').set('Authorization', till2).expect(200);
    expect(res2.body).toEqual({ lastReceiptSeq: 0 });
  });

  it('keeps payments and till shifts, and gives the till its receipt header', async () => {
    const id = '01938a6e-0000-7000-8000-000000000010';
    const shiftId = '01938a6e-0000-7000-8000-0000000000aa';
    const unpaid = order(id, 'T1-000010', 1);
    const paid: PosOrder = {
      ...unpaid,
      version: 2,
      status: 'PAID',
      paidAt: '2026-12-04T05:10:00.000Z',
      shiftId,
      payments: [
        { id: `${id.slice(0, -3)}P01`, method: 'CASH', status: 'APPROVED', amountMinor: unpaid.totalMinor, tenderedMinor: 200000, changeMinor: 20000, reference: null, cardLast4: null, takenBy: 'staff0000001', takenAt: '2026-12-04T05:10:00.000Z', shiftId, refundOf: null },
      ],
    };
    const shift: PosShift = {
      id: shiftId,
      status: 'CLOSED',
      businessDate: '2026-12-04',
      openedBy: 'staff0000001',
      openedAt: '2026-12-04T04:00:00.000Z',
      openingFloatMinor: 500000,
      closedBy: 'staff0000001',
      closedAt: '2026-12-04T12:00:00.000Z',
      countedCashMinor: 680000,
      expectedCashMinor: 680000,
      varianceMinor: 0,
      closeNote: null,
      version: 3,
      movements: [],
      totals: { orders: 1, salesMinor: 180000, taxMinor: 27458, discountMinor: 0, voidedOrders: 0, refundsMinor: 0, byMethod: { CASH: 180000, CARD_TERMINAL: 0, CARD_INTEGRATED: 0, VOUCHER: 0 }, payInsMinor: 0, payOutsMinor: 0, expectedCashMinor: 680000 },
    };
    const r = await push(till1, [event(unpaid, 'order.created'), event(paid, 'order.payment_added'), { ...event(order('s', 'T1-0', 1)), type: 'shift.closed', aggregateId: shiftId, payload: shift }]);
    expect(statuses(r)).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
    expect((await dashboard()).find((o) => o.posOrderId === id)).toMatchObject({ status: 'PAID' });
    const db = app.get(DataSource);
    const [row] = await db.query(`SELECT "paidAt" FROM sales_order WHERE "posOrderId" = $1`, [id]);
    expect(row.paidAt).toEqual(new Date('2026-12-04T05:10:00.000Z'));

    const shifts = await request(app.getHttpServer()).get(`/branches/${branchId}/shifts`).query({ date: '2026-12-04' }).set(as(owner, tenantId)).expect(200);
    expect(shifts.body).toEqual([expect.objectContaining({ status: 'CLOSED', openingFloatMinor: 500000, countedCashMinor: 680000, varianceMinor: 0 })]);

    // Another till cannot overwrite it; a broken payment is refused.
    expect((await push(till2, [{ ...event(order('s2', 'T2-0', 1)), type: 'shift.closed', aggregateId: shiftId, payload: { ...shift, version: 9 } }])).results[0]).toMatchObject({
      status: 'REJECTED',
      error: 'This shift belongs to another till',
    });
    const badPay = { ...paid, id: '01938a6e-0000-7000-8000-000000000011', receiptNo: 'T1-000011', payments: [{ ...paid.payments[0]!, method: 'CHEQUE' }] } as unknown as PosOrder;
    expect((await push(till1, [event(badPay)])).results[0]).toMatchObject({ status: 'REJECTED', error: expect.stringMatching(/payments/) });

    const pull = await request(app.getHttpServer()).get('/sync/pull').set('Authorization', till1).expect(200);
    expect(pull.body.settings.receiptHeader).toEqual({ businessName: 'Push Cafe', branchName: 'Push Cafe PC1', address: '1 Main Street, Colombo', phone: null });
  });

  it('checks the request, the device and the tenant', async () => {
    const server = app.getHttpServer();
    const many = Array.from({ length: 51 }, (_, i) => event(order(`many-${i}`, `T1-1${i}`, 1)));
    await push(till1, many, 400);
    await push(till1, [{ ...event(order('k', 'T1-000099', 1)), idempotencyKey: 'bad key!' }], 400);
    await push('Device nope.nope', [event(order('n', 'T1-000098', 1))], 401);
    await request(server).post('/sync/push').send({ events: [] }).expect(401);

    // Another tenant's owner cannot see these orders.
    const other = await setUpTenant(app, rival, 'Rival Cafe', 'RC1');
    await request(server).get(`/branches/${branchId}/orders`).query({ date: '2026-12-04' }).set(as(rival, other.tenantId)).expect(404);
  });
});

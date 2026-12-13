/**
 * Stage 11: sales reports and stock (recipes, deliveries, waste, counts).
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { orderTaxInput, type PosOrder, type PosPayment, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `bo-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const orderId = (n: number) => `01938a70-0000-7000-8000-${String(n).padStart(12, '0')}`;

runE2e('Stage 11: back office (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let rivalTenant: string;
  let branchId: string;
  let till: string;
  let biryani: string;
  let tea: string;
  let large: string;
  let rice: string;
  let chicken: string;
  let milk: string;

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, BackOfficeModule]);
    owner = await makeUser(app, 'bo-owner@example.com');
    rival = await makeUser(app, 'bo-rival@example.com');
    const t = await setUpTenant(app, owner, 'Stock Cafe', 'SC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    rivalTenant = (await setUpTenant(app, rival, 'Rival Stock', 'RS1')).tenantId;
    const s = app.getHttpServer();
    const cat = (await request(s).post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    const base = { categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE' };
    biryani = (await request(s).post('/menu/products').set(as(owner, tenantId)).send({ ...base, name: 'Biryani', priceMinor: 180000 }).expect(201)).body.id;
    const t2 = (
      await request(s)
        .post('/menu/products')
        .set(as(owner, tenantId))
        .send({ ...base, name: 'Tea', priceMinor: 25000, unitCode: 'CUP', variants: [{ name: 'Small', priceMinor: 25000 }, { name: 'Large', priceMinor: 35000 }] })
        .expect(201)
    ).body;
    tea = t2.id;
    large = t2.variants.find((v: { name: string }) => v.name === 'Large').id;
  });

  afterAll(async () => {
    await app?.close();
  });

  const server = () => app.getHttpServer();
  const api = (method: 'get' | 'post' | 'put' | 'patch', path: string, body?: object, who = owner, tenant = tenantId) => {
    const r = request(server())[method](path).set(as(who, tenant));
    return body ? r.send(body) : r;
  };

  function sale(n: number, status: PosOrder['status'], lines: { productId: string; variantId?: string | null; name: string; quantity: number; price: number }[], version = 1): PosOrder {
    const id = orderId(n);
    const paidAt = '2026-12-04T06:30:00.000Z'; // 12:00 in Colombo
    const base: PosOrder = {
      id,
      receiptNo: `T1-${String(n).padStart(6, '0')}`,
      status,
      channel: n % 2 ? 'TAKEAWAY' : 'DINE_IN',
      tableLabel: n % 2 ? null : '4',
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
      openedAt: '2026-12-04T06:00:00.000Z',
      updatedAt: '2026-12-04T06:30:00.000Z',
      version,
      voidReason: null,
      payments: [],
      paidAt: status === 'PAID' || status === 'REFUNDED' ? paidAt : null,
      shiftId: null,
      kitchenTickets: [
        { id: `${id.slice(0, -3)}K01`, station: 'MAIN', number: n, kind: 'NEW', status: 'DONE', lineIds: [], createdAt: '2026-12-04T06:00:00.000Z', startedAt: null, readyAt: '2026-12-04T06:12:00.000Z', doneAt: null },
      ],
      lines: lines.map((l, i) => ({
        id: `${id.slice(0, -3)}L0${i}`,
        position: i + 1,
        productId: l.productId,
        variantId: l.variantId ?? null,
        name: l.name,
        variantName: l.variantId ? 'Large' : null,
        modifiers: [],
        quantity: l.quantity,
        unitPriceMinor: l.price,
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
      })),
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    const lineTotals = new Map(r.lines.map((l) => [l.id, l]));
    const withTotals = { ...base, lines: base.lines.map((l) => ({ ...l, taxMinor: lineTotals.get(l.id)!.taxMinor, totalMinor: lineTotals.get(l.id)!.totalMinor })), netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor };
    const pay = (method: PosPayment['method'], amountMinor: number, refundOf: string | null = null): PosPayment => ({
      id: `${id.slice(0, -3)}P${refundOf ? "R" : "0"}`,
      method,
      status: 'APPROVED',
      amountMinor,
      tenderedMinor: null,
      changeMinor: 0,
      reference: method === 'CASH' ? null : 'AB12CD',
      cardLast4: null,
      takenBy: 'staff0000001',
      takenAt: paidAt,
      shiftId: 'shift',
      refundOf,
    });
    if (status === 'PAID') withTotals.payments = [pay(n === 2 ? 'CARD_TERMINAL' : 'CASH', r.totalMinor)];
    if (status === 'REFUNDED') withTotals.payments = [pay('CASH', r.totalMinor), pay('CASH', -r.totalMinor, 'x')];
    return withTotals;
  }
  const push = async (...orders: PosOrder[]) => {
    const events: SyncPushEvent[] = orders.map((o) => ({ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }));
    const r = await request(server()).post('/sync/push').set('Authorization', till).send({ events }).expect(200);
    expect(r.body.results).toEqual(orders.map(() => expect.objectContaining({ status: "APPLIED" })));
  };
  const level = async (id: string) => ((await api('get', `/branches/${branchId}/stock`).expect(200)).body as { stockItemId: string; quantity: number; low: boolean; valueMinor: number | null }[]).find((l) => l.stockItemId === id)!;

  it('sets up stock items and recipes, and checks units and quantities', async () => {
    await api('post', '/stock-items', { name: 'Rice', unitCode: 'BUCKET' }).expect(400);
    rice = (await api('post', '/stock-items', { name: 'Basmati rice', unitCode: 'KG', unitCostMinor: 30000, reorderLevel: 2 }).expect(201)).body.id;
    chicken = (await api('post', '/stock-items', { name: 'Chicken', unitCode: 'KG', unitCostMinor: 120000, reorderLevel: 5 }).expect(201)).body.id;
    milk = (await api('post', '/stock-items', { name: 'Milk', unitCode: 'L' }).expect(201)).body.id;
    await api('post', '/stock-items', { name: 'Chicken', unitCode: 'KG' }).expect(409);

    await api('put', `/menu/products/${biryani}/recipe`, { lines: [{ stockItemId: rice, quantity: 0.0001 }] }).expect(400);
    await api('put', `/menu/products/${biryani}/recipe`, { lines: [{ stockItemId: rice, quantity: 0.25 }, { stockItemId: chicken, quantity: 0.2 }] }).expect(200);
    // Tea: a small cup uses 0.05 L of milk; the large size has its own recipe.
    await api('put', `/menu/products/${tea}/recipe`, {
      lines: [
        { stockItemId: milk, quantity: 0.05 },
        { stockItemId: milk, variantId: large, quantity: 0.08 },
      ],
    }).expect(200);
    expect((await api('get', `/menu/products/${biryani}/recipe`).expect(200)).body).toHaveLength(2);
  });

  it('records deliveries, and refuses waste without a reason', async () => {
    await api('post', `/branches/${branchId}/stock-movements`, { stockItemId: rice, type: 'RECEIVE', quantity: 10, unitCostMinor: 32000 }).expect(201);
    await api('post', `/branches/${branchId}/stock-movements`, { stockItemId: chicken, type: 'RECEIVE', quantity: 6 }).expect(201);
    await api('post', `/branches/${branchId}/stock-movements`, { stockItemId: milk, type: 'RECEIVE', quantity: 2 }).expect(201);
    await api('post', `/branches/${branchId}/stock-movements`, { stockItemId: rice, type: 'WASTE', quantity: 0.5 }).expect(400);
    const w = await api('post', `/branches/${branchId}/stock-movements`, { stockItemId: rice, type: 'WASTE', quantity: 0.5, reason: 'Spilled' }).expect(201);
    expect(w.body.quantity).toBe(9.5);
    expect(await level(rice)).toMatchObject({ quantity: 9.5, low: false, valueMinor: 304000 }); // the delivery's cost is now the item's cost
  });

  it('uses up stock for each paid sale, once, from the recipes', async () => {
    const paid = sale(1, 'PAID', [
      { productId: biryani, name: 'Biryani', quantity: 2, price: 180000 },
      { productId: tea, name: 'Tea', quantity: 1, price: 25000 },
      { productId: tea, variantId: large, name: 'Tea', quantity: 2, price: 35000 },
    ]);
    await push(paid);
    expect(await level(rice)).toMatchObject({ quantity: 9 });
    expect(await level(chicken)).toMatchObject({ quantity: 5.6, low: false });
    expect(await level(milk)).toMatchObject({ quantity: 2 - 0.05 - 0.16 });

    // The same sale again (e.g. a later version, then refunded) does not use stock twice.
    await push({ ...sale(1, 'REFUNDED', [{ productId: biryani, name: 'Biryani', quantity: 2, price: 180000 }], 2) });
    expect(await level(rice)).toMatchObject({ quantity: 9 });

    // An open order uses nothing yet.
    await push(sale(3, 'OPEN', [{ productId: biryani, name: 'Biryani', quantity: 5, price: 180000 }]));
    expect(await level(rice)).toMatchObject({ quantity: 9 });

    await push(sale(2, 'PAID', [{ productId: biryani, name: 'Biryani', quantity: 4, price: 180000 }]));
    expect(await level(chicken)).toMatchObject({ quantity: 4.8, low: true });
    const moves = (await api('get', `/branches/${branchId}/stock-movements?from=2026-01-01&to=2030-12-31`).expect(200)).body as { type: string }[];
    expect(moves.filter((m) => m.type === 'SALE')).toHaveLength(5); // sale 1: rice, chicken, milk; sale 2: rice, chicken
  });

  it('books the difference a stock count finds, and values it', async () => {
    const count = (await api('post', `/branches/${branchId}/stock-counts`, { lines: [{ stockItemId: rice, counted: 7.8 }, { stockItemId: chicken, counted: 4.8 }], note: 'Month end' }).expect(201)).body;
    expect(count.lines).toEqual([
      expect.objectContaining({ name: 'Basmati rice', expectedMilli: 8000, countedMilli: 7800, varianceMilli: -200, varianceValueMinor: -6400 }),
      expect.objectContaining({ name: 'Chicken', expectedMilli: 4800, countedMilli: 4800, varianceMilli: 0, varianceValueMinor: 0 }),
    ]);
    expect(await level(rice)).toMatchObject({ quantity: 7.8 });
    expect((await api('get', `/branches/${branchId}/stock-counts`).expect(200)).body).toHaveLength(1);
  });

  it('reports sales by day, payment, channel, hour, item and kitchen time', async () => {
    await push(sale(4, 'VOIDED', [{ productId: biryani, name: 'Biryani', quantity: 1, price: 180000 }]));
    const r = (await api('get', `/reports/sales?from=2026-12-04&to=2026-12-04&branchId=${branchId}`).expect(200)).body;
    expect(r.orders).toEqual({ paid: 1, refunded: 1, voided: 1, open: 1 });
    expect(r.salesMinor).toBe(720000);
    expect(r.refundsMinor).toBe(360000);
    expect(r.byPayment).toEqual({ CASH: 0, CARD_TERMINAL: 720000, CARD_INTEGRATED: 0, VOUCHER: 0 });
    expect(r.byChannel).toEqual([{ channel: 'DINE_IN', orders: 1, salesMinor: 720000 }]);
    expect(r.byHour).toEqual([{ hour: 12, orders: 1, salesMinor: 720000 }]);
    expect(r.topItems[0]).toEqual({ name: 'Biryani', quantity: 4, salesMinor: 720000 });
    expect(r.kitchen).toEqual([{ station: 'MAIN', tickets: 4, averageMinutesToReady: 12 }]);
    // All branches when no branch is given.
    expect((await api('get', '/reports/sales?from=2026-12-04&to=2026-12-04').expect(200)).body.salesMinor).toBe(720000);
    await api('get', '/reports/sales?from=2026-01-01&to=2026-12-31').expect(400);
  });

  it('keeps each tenant to its own stock and reports', async () => {
    await api('get', `/branches/${branchId}/stock`, undefined, rival, rivalTenant).expect(404);
    await api('get', `/reports/sales?from=2026-12-04&to=2026-12-04&branchId=${branchId}`, undefined, rival, rivalTenant).expect(404);
    await api('put', `/menu/products/${biryani}/recipe`, { lines: [] }, rival, rivalTenant).expect(404);
    expect((await api('get', '/stock-items', undefined, rival, rivalTenant).expect(200)).body).toEqual([]);
  });
});

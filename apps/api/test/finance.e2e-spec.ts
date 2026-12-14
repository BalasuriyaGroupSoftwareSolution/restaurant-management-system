/**
 * Phase 5, cash and finance: expense categories, the cash book with petty
 * cash, card settlements against card sales, daily finance and a simple
 * profit and loss. Real PostgreSQL.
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
import { FinanceModule } from '../src/finance/finance.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

const DAY = '2026-12-04';

runE2e('Cash and finance (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let accountant: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let rivalTenant: string;
  let till: string;
  let kottu: string;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, BackOfficeModule, FinanceModule]);
    owner = await makeUser(app, 'fin-owner@example.com');
    accountant = await makeUser(app, 'fin-accountant@example.com');
    cashier = await makeUser(app, 'fin-cashier@example.com');
    rival = await makeUser(app, 'fin-rival@example.com');
    const t = await setUpTenant(app, owner, 'Money Cafe', 'FN1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'finance.advanced', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Anoma', role: 'ACCOUNTANT', userEmail: accountant.email }).expect(201);
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    rivalTenant = (await setUpTenant(app, rival, 'Rival Money', 'RF1')).tenantId;
    await app.get(EntitlementsService).changeTenantFeature(rival.id, rivalTenant, 'finance.advanced', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    kottu = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Kottu', priceMinor: 100000 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  function sale(n: number, quantity: number, method: 'CASH' | 'CARD_TERMINAL'): PosOrder {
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
          productId: kottu,
          variantId: null,
          name: 'Kottu',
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
      payments: [{ id: `${id.slice(0, -3)}P00`, method, status: 'APPROVED', amountMinor: r.totalMinor, tenderedMinor: null, changeMinor: 0, reference: null, cardLast4: null, takenBy: 'staff0000001', takenAt: at, shiftId: 'shift', refundOf: null }],
    };
  }

  it('cash book: categories, petty cash top-ups and spending, voids keep the row', async () => {
    const cats = (await api().get('/expense-categories').set(as(accountant, tenantId)).expect(200)).body;
    expect(cats.map((c: { name: string }) => c.name)).toContain('Gas');
    const gas = cats.find((c: { name: string }) => c.name === 'Gas').id;
    await api().get('/expense-categories').set(as(cashier, tenantId)).expect(403);
    await api().post('/expense-categories').set(as(owner, tenantId)).send({ name: 'Gas' }).expect(409);

    const book = (body: object) => api().post(`/branches/${branchId}/expenses`).set(as(accountant, tenantId)).send(body);
    await book({ categoryId: gas, date: DAY, amountMinor: 50000, method: 'PETTY_CASH' }).expect(409); // nothing in petty cash yet
    await book({ kind: 'TOP_UP', date: DAY, amountMinor: 100000, method: 'BANK' }).expect(201);
    await book({ categoryId: gas, date: DAY, amountMinor: 45000, method: 'PETTY_CASH', payee: 'Litro' }).expect(201);
    const rent = cats.find((c: { name: string }) => c.name === 'Rent').id;
    await book({ categoryId: rent, date: DAY, amountMinor: 2000000, method: 'BANK' }).expect(201);
    const wrong = (await book({ categoryId: gas, date: DAY, amountMinor: 5000, method: 'PETTY_CASH' }).expect(201)).body.id;
    await api().post(`/expenses/${wrong}/void`).set(as(owner, tenantId)).send({ reason: 'Entered twice' }).expect(204);

    const r = (await api().get(`/branches/${branchId}/expenses?from=${DAY}&to=${DAY}`).set(as(owner, tenantId)).expect(200)).body;
    expect(r.pettyCashMinor).toBe(55000);
    expect(r.totalMinor).toBe(2045000);
    expect(r.byCategory).toEqual([{ name: 'Rent', amountMinor: 2000000 }, { name: 'Gas', amountMinor: 45000 }]);
    expect(r.rows.find((x: { id: string }) => x.id === wrong)).toMatchObject({ voided: true, voidReason: 'Entered twice' });
    // Other tenants see none of it.
    await api().post(`/expenses/${wrong}/void`).set(as(rival, rivalTenant)).send({ reason: 'x' }).expect(404);
    await api().get(`/branches/${branchId}/expenses?from=${DAY}&to=${DAY}`).set(as(rival, rivalTenant)).expect(404);
  });

  it('card settlements against card sales, daily finance and profit and loss', async () => {
    const a = sale(1, 3, 'CARD_TERMINAL');
    const b = sale(2, 2, 'CASH');
    const events: SyncPushEvent[] = [a, b].map((o, i) => ({ idempotencyKey: `fin-${process.pid}-${i}-x`, type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }));
    await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);

    let s = (await api().get(`/branches/${branchId}/settlements?from=${DAY}&to=${DAY}`).set(as(accountant, tenantId)).expect(200)).body;
    expect(s.byDay).toEqual([expect.objectContaining({ date: DAY, cardSalesMinor: a.totalMinor, status: 'WAITING' })]);
    const fee = Math.round(a.totalMinor * 0.02);
    await api().post(`/branches/${branchId}/settlements`).set(as(accountant, tenantId)).send({ salesDate: DAY, receivedOn: '2026-12-06', provider: 'Card bank', amountMinor: a.totalMinor - fee - 1000, feeMinor: fee }).expect(201);
    s = (await api().get(`/branches/${branchId}/settlements?from=${DAY}&to=${DAY}`).set(as(accountant, tenantId)).expect(200)).body;
    expect(s.byDay[0]).toMatchObject({ status: 'DIFFERENT', differenceMinor: 1000, feeMinor: fee });

    const d = (await api().get(`/reports/daily-finance?from=${DAY}&to=${DAY}&branchId=${branchId}`).set(as(owner, tenantId)).expect(200)).body;
    expect(d.days).toEqual([expect.objectContaining({ date: DAY, salesMinor: a.totalMinor + b.totalMinor, cardMinor: a.totalMinor, cashMinor: b.totalMinor, expensesMinor: 2045000, pettyCashSpentMinor: 45000 })]);

    const p = (await api().get(`/reports/profit-and-loss?from=${DAY}&to=${DAY}`).set(as(accountant, tenantId)).expect(200)).body;
    const net = a.netMinor + b.netMinor;
    expect(p).toMatchObject({ kind: 'ESTIMATE', netSalesMinor: net, costOfSalesMinor: 0, costOfSalesSource: 'NO_STOCK_RECORDS', expensesMinor: 2045000, netProfitMinor: net - 2045000 });
    await api().get(`/reports/profit-and-loss?from=${DAY}&to=${DAY}`).set(as(cashier, tenantId)).expect(403);
  });
});

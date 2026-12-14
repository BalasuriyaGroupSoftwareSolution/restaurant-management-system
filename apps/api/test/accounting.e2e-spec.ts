/**
 * Phase 7 accounting export: a balanced journal per day and branch with the
 * restaurant's own account codes, as JSON and as CSV. Real PostgreSQL.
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
import { AccountingModule } from '../src/accounting/accounting.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

const DAY = '2026-12-04';

runE2e('Accounting export (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let accountant: UserEntity;
  let manager: UserEntity;
  let tenantId: string;
  let branchId: string;
  let till: string;
  let kottu: string;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, BackOfficeModule, FinanceModule, AccountingModule]);
    owner = await makeUser(app, 'acc-owner@example.com');
    accountant = await makeUser(app, 'acc-accountant@example.com');
    manager = await makeUser(app, 'acc-manager@example.com');
    const t = await setUpTenant(app, owner, 'Ledger Cafe', 'LC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    for (const key of ['finance.advanced', 'accounting.integration']) await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, key, { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Anoma', role: 'ACCOUNTANT', userEmail: accountant.email }).expect(201);
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Mala', role: 'MANAGER', userEmail: manager.email }).expect(201);
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    kottu = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Kottu', priceMinor: 100000 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  function sale(n: number, quantity: number, method: 'CASH' | 'CARD_TERMINAL'): PosOrder {
    const id = `01938a72-0000-7000-8000-${String(n).padStart(12, '0')}`;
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
  it('builds a balanced journal with the restaurant\'s account codes', async () => {
    const a = sale(1, 2, 'CASH');
    const b = sale(2, 1, 'CARD_TERMINAL');
    for (const o of [a, b]) {
      const events: SyncPushEvent[] = [{ idempotencyKey: `acc-${process.pid}-${o.id}`, type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
      const res = await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);
      expect(res.body.results[0]).toMatchObject({ status: 'APPLIED' });
    }
    const cats = (await api().get('/expense-categories').set(as(owner, tenantId)).expect(200)).body as { id: string; name: string }[];
    const gas = cats.find((c) => c.name === 'Gas')!.id;
    const book = (body: object) => api().post(`/branches/${branchId}/expenses`).set(as(accountant, tenantId)).send(body);
    await book({ kind: 'TOP_UP', date: DAY, amountMinor: 100000, method: 'BANK' }).expect(201);
    await book({ categoryId: gas, date: DAY, amountMinor: 45000, method: 'PETTY_CASH' }).expect(201);
    const wrong = (await book({ categoryId: gas, date: DAY, amountMinor: 5000, method: 'PETTY_CASH' }).expect(201)).body.id;
    await api().post(`/expenses/${wrong}/void`).set(as(owner, tenantId)).send({ reason: 'Twice' }).expect(204);
    await api().post(`/branches/${branchId}/settlements`).set(as(accountant, tenantId)).send({ salesDate: DAY, receivedOn: '2026-12-05', provider: 'Card bank', amountMinor: b.totalMinor - 2000, feeMinor: 2000 }).expect(201);

    // Own codes for sales and gas.
    await api().put('/accounting/accounts').set(as(accountant, tenantId)).send({ accounts: [{ key: 'SALES', code: '41000', name: 'Restaurant sales' }, { key: `EXPENSE:${gas}`, code: '7300', name: 'Cooking gas' }] }).expect(200);
    await api().put('/accounting/accounts').set(as(accountant, tenantId)).send({ accounts: [{ key: 'NOPE', code: '1', name: 'x' }] }).expect(400);
    await api().get('/accounting/accounts').set(as(manager, tenantId)).expect(403);

    const j = (await api().get(`/accounting/journal?from=${DAY}&to=2026-12-05`).set(as(accountant, tenantId)).expect(200)).body;
    expect(j.totals.debitMinor).toBe(j.totals.creditMinor);
    for (const e of j.entries) expect(e.lines.reduce((s: number, l: { debitMinor: number; creditMinor: number }) => s + l.debitMinor - l.creditMinor, 0)).toBe(0);
    expect(j.entries.map((e: { date: string; journal: string }) => `${e.date} ${e.journal}`)).toEqual([`${DAY} SALES`, `${DAY} EXPENSES`, `${DAY} PETTY_CASH`, '2026-12-05 CARD_SETTLEMENT']);
    const salesEntry = j.entries[0];
    const line = (key: string) => salesEntry.lines.find((l: { key: string }) => l.key === key);
    expect(line('CASH')).toMatchObject({ code: '1000', debitMinor: a.totalMinor });
    expect(line('CARD_CLEARING')).toMatchObject({ debitMinor: b.totalMinor });
    expect(line('SALES')).toMatchObject({ code: '41000', account: 'Restaurant sales', creditMinor: a.netMinor + b.netMinor });
    expect(line('VAT_OUTPUT')).toMatchObject({ creditMinor: a.taxMinor + b.taxMinor });
    expect(j.entries[1].lines).toEqual([
      expect.objectContaining({ code: '7300', debitMinor: 45000 }),
      expect.objectContaining({ key: 'PETTY_CASH', creditMinor: 45000 }),
    ]);
    expect(j.entries[3].lines).toEqual([
      expect.objectContaining({ key: 'BANK', debitMinor: b.totalMinor - 2000 }),
      expect.objectContaining({ key: 'CARD_FEES', debitMinor: 2000 }),
      expect.objectContaining({ key: 'CARD_CLEARING', creditMinor: b.totalMinor }),
    ]);

    const csv = (await api().get(`/accounting/journal.csv?from=${DAY}&to=${DAY}`).set(as(owner, tenantId)).expect(200).expect('Content-Type', /text\/csv/)).text;
    const rows = csv.trim().split('\r\n');
    expect(rows[0]).toBe('Date,Journal,Reference,Branch,Account code,Account name,Description,Debit,Credit,Currency');
    expect(rows).toContain(`${DAY},EXPENSES,DF-20261204-LC1-0002,LC1,7300,Cooking gas,"Expenses, 1 items",450.00,,LKR`);
  });

  it('needs the accounting module', async () => {
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'accounting.integration', { status: 'SUSPENDED', source: 'GRANT', note: 'e2e' });
    await api().get(`/accounting/journal?from=${DAY}&to=${DAY}`).set(as(owner, tenantId)).expect(403);
  });
});

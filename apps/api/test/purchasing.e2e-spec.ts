/**
 * Phase 3, purchasing: suppliers, purchase orders through goods received
 * into stock (with weighted average cost), reorder suggestions, supplier
 * payments and balances, and the purchases report. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
import { PurchasingModule } from '../src/purchasing/purchasing.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Purchasing (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let accountant: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let rivalTenant: string;
  let rice: string;
  let oil: string;
  let freshCo: string;
  const today = new Date().toISOString().slice(0, 10);
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, BackOfficeModule, PurchasingModule]);
    owner = await makeUser(app, 'po-owner@example.com');
    accountant = await makeUser(app, 'po-accountant@example.com');
    cashier = await makeUser(app, 'po-cashier@example.com');
    rival = await makeUser(app, 'po-rival@example.com');
    const t = await setUpTenant(app, owner, 'Buying Cafe', 'BY1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Anoma', role: 'ACCOUNTANT', userEmail: accountant.email }).expect(201);
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    rivalTenant = (await setUpTenant(app, rival, 'Rival Cafe', 'RV1')).tenantId;
    rice = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Basmati rice', unitCode: 'KG', unitCostMinor: 30000, reorderLevel: 10 }).expect(201)).body.id;
    oil = (await api().post('/stock-items').set(as(owner, tenantId)).send({ name: 'Coconut oil', unitCode: 'L', unitCostMinor: 90000, reorderLevel: 4 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('managers keep suppliers; names are unique; cashiers cannot see them', async () => {
    freshCo = (await api().post('/suppliers').set(as(owner, tenantId)).send({ name: 'Fresh Co', phone: '0112345678', email: 'orders@fresh.example', paymentTermsDays: 14 }).expect(201)).body.id;
    await api().post('/suppliers').set(as(owner, tenantId)).send({ name: 'fresh co' }).expect(409);
    await api().post('/suppliers').set(as(owner, tenantId)).send({ name: 'Bad', email: 'nope' }).expect(400);
    await api().get('/suppliers').set(as(cashier, tenantId)).expect(403);
    expect((await api().get('/suppliers').set(as(accountant, tenantId)).expect(200)).body).toMatchObject([{ name: 'Fresh Co', paymentTermsDays: 14, owedMinor: 0 }]);
    await api().post('/suppliers').set(as(accountant, tenantId)).send({ name: 'Accountant Co' }).expect(403);
  });

  it('suggests what to reorder, and an order goes from draft to sent to received into stock', async () => {
    // Nothing in stock yet: both items are under their reorder level.
    const before = (await api().get(`/branches/${branchId}/reorder-suggestions`).set(as(owner, tenantId)).expect(200)).body;
    expect(before.map((s: { name: string; suggested: number }) => [s.name, s.suggested])).toEqual([
      ['Basmati rice', 20],
      ['Coconut oil', 8],
    ]);

    const draft = (await api().post(`/branches/${branchId}/purchase-orders`).set(as(owner, tenantId)).send({ supplierId: freshCo, expectedOn: today, lines: [{ stockItemId: rice, quantity: 20, unitCostMinor: 32000 }, { stockItemId: oil, quantity: 8, unitCostMinor: 95000 }] }).expect(201)).body;
    expect(draft).toMatchObject({ number: 'PO-00001', status: 'DRAFT', supplierName: 'Fresh Co', totalMinor: 20 * 32000 + 8 * 95000 });
    // On order now, so no longer suggested.
    expect((await api().get(`/branches/${branchId}/reorder-suggestions`).set(as(owner, tenantId)).expect(200)).body).toEqual([]);

    await api().post(`/purchase-orders/${draft.id}/receive`).set(as(owner, tenantId)).send({ lines: [{ lineId: draft.lines[0].id, quantity: 1 }] }).expect(409); // not sent yet
    const edited = (await api().patch(`/purchase-orders/${draft.id}`).set(as(owner, tenantId)).send({ lines: [{ stockItemId: rice, quantity: 20, unitCostMinor: 31000 }, { stockItemId: oil, quantity: 8, unitCostMinor: 95000 }] }).expect(200)).body;
    expect(edited.totalMinor).toBe(20 * 31000 + 8 * 95000);
    await api().post(`/purchase-orders/${draft.id}/send`).set(as(owner, tenantId)).expect(201);
    await api().patch(`/purchase-orders/${draft.id}`).set(as(owner, tenantId)).send({ note: 'late change' }).expect(409);

    // Half the rice comes, at a higher price on the delivery note.
    const [riceLine, oilLine] = edited.lines;
    let po = (await api().post(`/purchase-orders/${draft.id}/receive`).set(as(owner, tenantId)).send({ lines: [{ lineId: riceLine.id, quantity: 10, unitCostMinor: 33000 }] }).expect(201)).body;
    expect(po.status).toBe('PARTLY_RECEIVED');
    let stock = (await api().get(`/branches/${branchId}/stock`).set(as(owner, tenantId)).expect(200)).body;
    const riceStock = () => stock.find((s: { stockItemId: string }) => s.stockItemId === rice);
    expect(riceStock().quantity).toBe(10);
    // Nothing was on hand, so the cost is the delivery price.
    let items = (await api().get('/stock-items').set(as(owner, tenantId)).expect(200)).body;
    expect(items.find((i: { id: string }) => i.id === rice).unitCostMinor).toBe(33000);

    // The rest arrives at the order price: 10 at 330 and 10 at 310 average to 320.
    po = (await api().post(`/purchase-orders/${draft.id}/receive`).set(as(owner, tenantId)).send({ lines: [{ lineId: riceLine.id, quantity: 10 }, { lineId: oilLine.id, quantity: 8 }], note: 'Invoice 7781' }).expect(201)).body;
    expect(po.status).toBe('RECEIVED');
    expect(po.receivedValueMinor).toBe(10 * 33000 + 10 * 31000 + 8 * 95000);
    stock = (await api().get(`/branches/${branchId}/stock`).set(as(owner, tenantId)).expect(200)).body;
    expect(riceStock().quantity).toBe(20);
    items = (await api().get('/stock-items').set(as(owner, tenantId)).expect(200)).body;
    expect(items.find((i: { id: string }) => i.id === rice).unitCostMinor).toBe(32000);
    await api().post(`/purchase-orders/${draft.id}/receive`).set(as(owner, tenantId)).send({ lines: [{ lineId: riceLine.id, quantity: 1 }] }).expect(409); // closed
    await api().post(`/purchase-orders/${draft.id}/cancel`).set(as(owner, tenantId)).send({}).expect(409);

    const moves = (await api().get(`/branches/${branchId}/stock-movements?from=${today}&to=${today}`).set(as(owner, tenantId)).expect(200)).body;
    expect(moves.filter((mv: { type: string }) => mv.type === 'RECEIVE')).toHaveLength(3);
  });

  it('a short delivery can be closed; a sent order with nothing received can be cancelled', async () => {
    const po = (await api().post(`/branches/${branchId}/purchase-orders`).set(as(owner, tenantId)).send({ supplierId: freshCo, lines: [{ stockItemId: oil, quantity: 10, unitCostMinor: 95000 }] }).expect(201)).body;
    await api().post(`/purchase-orders/${po.id}/send`).set(as(owner, tenantId)).expect(201);
    await api().post(`/purchase-orders/${po.id}/receive`).set(as(owner, tenantId)).send({ lines: [{ lineId: po.lines[0].id, quantity: 4 }] }).expect(201);
    await api().post(`/purchase-orders/${po.id}/cancel`).set(as(owner, tenantId)).send({}).expect(409);
    expect((await api().post(`/purchase-orders/${po.id}/close`).set(as(owner, tenantId)).send({ reason: 'Out of stock at supplier' }).expect(201)).body.status).toBe('RECEIVED');

    const other = (await api().post(`/branches/${branchId}/purchase-orders`).set(as(owner, tenantId)).send({ supplierId: freshCo, lines: [{ stockItemId: rice, quantity: 5, unitCostMinor: 30000 }] }).expect(201)).body;
    expect(other.number).toBe('PO-00003');
    await api().post(`/purchase-orders/${other.id}/send`).set(as(owner, tenantId)).expect(201);
    expect((await api().post(`/purchase-orders/${other.id}/cancel`).set(as(owner, tenantId)).send({ reason: 'Ordered by mistake' }).expect(201)).body.status).toBe('CANCELLED');
    // A supplier with open orders cannot be removed.
    const open = (await api().post(`/branches/${branchId}/purchase-orders`).set(as(owner, tenantId)).send({ supplierId: freshCo, lines: [{ stockItemId: rice, quantity: 1, unitCostMinor: 30000 }] }).expect(201)).body;
    await api().delete(`/suppliers/${freshCo}`).set(as(owner, tenantId)).expect(409);
    await api().post(`/purchase-orders/${open.id}/cancel`).set(as(owner, tenantId)).send({}).expect(201);
  });

  it('accountants record payments; the balance owed and the purchases report add up; other restaurants see nothing', async () => {
    const received = 10 * 33000 + 10 * 31000 + 8 * 95000 + 4 * 95000;
    await api().post(`/suppliers/${freshCo}/payments`).set(as(accountant, tenantId)).send({ amountMinor: 500000, paidOn: today, method: 'BANK', reference: 'TT-1' }).expect(201);
    await api().post(`/suppliers/${freshCo}/payments`).set(as(accountant, tenantId)).send({ amountMinor: 0, paidOn: today, method: 'BANK' }).expect(400);
    const [supplier] = (await api().get('/suppliers').set(as(accountant, tenantId)).expect(200)).body;
    expect(supplier).toMatchObject({ receivedMinor: received, paidMinor: 500000, owedMinor: received - 500000 });

    const report = (await api().get(`/reports/purchases?from=${today}&to=${today}`).set(as(accountant, tenantId)).expect(200)).body;
    expect(report).toMatchObject({ totalMinor: received, bySupplier: [{ name: 'Fresh Co', orders: 2, receivedMinor: received }] });

    await api().get('/suppliers').set(as(rival, rivalTenant)).expect(200).expect([]);
    await api().patch(`/suppliers/${freshCo}`).set(as(rival, rivalTenant)).send({ name: 'Stolen' }).expect(404);
    await api().get(`/branches/${branchId}/purchase-orders`).set(as(rival, rivalTenant)).expect(404);
  });

  it('is part of the purchasing module', async () => {
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'purchasing.basic', { status: 'SUSPENDED', source: 'GRANT', note: 'e2e' });
    const res = await api().get('/suppliers').set(as(owner, tenantId)).expect(403);
    expect(res.body.code ?? res.body.message).toBeTruthy();
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'purchasing.basic', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
  });
});

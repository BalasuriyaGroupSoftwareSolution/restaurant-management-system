/**
 * Customer intelligence, stage 2: customer records in the back office and on
 * the tills, orders linked to customers, permissions and tenant isolation,
 * against a real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `cust-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;

function order(id: string, receiptNo: string, o: Partial<PosOrder> = {}): PosOrder {
  const base: PosOrder = {
    id,
    receiptNo,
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
    businessDate: '2026-12-04',
    openedBy: 'staff0000001',
    openedAt: '2026-12-04T05:00:00.000Z',
    updatedAt: '2026-12-04T05:00:00.000Z',
    version: 1,
    voidReason: null,
    payments: [],
    paidAt: '2026-12-04T05:10:00.000Z',
    shiftId: null,
    kitchenTickets: [],
    lines: [
      {
        id: `${id}-L1`.slice(0, 36),
        position: 1,
        productId: 'prod00000001',
        variantId: null,
        name: 'Chicken Fried Rice',
        variantName: null,
        modifiers: [],
        quantity: 2,
        unitPriceMinor: 100000,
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
    ...o,
  };
  const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
  return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor };
}

const event = (o: PosOrder): SyncPushEvent => ({ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt });

runE2e('Customer records (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let manager: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let rivalTenantId: string;
  let till: string;
  let saman: string;

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, CustomersModule]);
    owner = await makeUser(app, 'cust-owner@example.com');
    manager = await makeUser(app, 'cust-manager@example.com');
    cashier = await makeUser(app, 'cust-cashier@example.com');
    rival = await makeUser(app, 'cust-rival@example.com');
    const t = await setUpTenant(app, owner, 'Customer Cafe', 'CC1');
    tenantId = t.tenantId;
    rivalTenantId = (await setUpTenant(app, rival, 'Rival Cafe', 'RC1')).tenantId;
    const server = app.getHttpServer();
    await request(server).post('/staff').set(as(owner, tenantId)).send({ displayName: 'Mala', role: 'MANAGER', userEmail: manager.email }).expect(201);
    await request(server).post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    till = await pairTerminal(app, owner, tenantId, t.branchId, 'T1');
  });

  afterAll(async () => {
    await app?.close();
  });

  const api = () => request(app.getHttpServer());

  it('registers a customer with a customer number and a normalised phone', async () => {
    const res = await api()
      .post('/customers')
      .set(as(manager, tenantId))
      .send({ name: 'Saman Perera', phone: '+94 77 123 4567', email: 'Saman@Example.com', dateOfBirth: '1990-05-01', marketingConsent: true, preferredChannel: 'SMS' })
      .expect(201);
    expect(res.body).toMatchObject({ code: 'C00001', phoneNormalized: '0771234567', email: 'saman@example.com', status: 'ACTIVE', marketingConsent: true, source: 'BACK_OFFICE' });
    expect(res.body.consentChangedAt).toBeTruthy();
    saman = res.body.id;
  });

  it('refuses the same number written another way', async () => {
    const res = await api().post('/customers').set(as(manager, tenantId)).send({ name: 'Someone', phone: '077 123 4567' }).expect(409);
    expect(res.body.message).toContain('C00001');
  });

  it('validates phone, e-mail and date of birth', async () => {
    await api().post('/customers').set(as(manager, tenantId)).send({ name: 'Bad', phone: '12' }).expect(400);
    await api().post('/customers').set(as(manager, tenantId)).send({ name: 'Bad', phone: '0711111111', email: 'not-an-email' }).expect(400);
    await api().post('/customers').set(as(manager, tenantId)).send({ name: 'Bad', phone: '0711111111', dateOfBirth: '2999-01-01' }).expect(400);
  });

  it('finds a customer by phone, and searches by name, phone and code', async () => {
    expect((await api().get('/customers/lookup').query({ phone: '0094771234567' }).set(as(manager, tenantId)).expect(200)).body.id).toBe(saman);
    await api().get('/customers/lookup').query({ phone: '0770000000' }).set(as(manager, tenantId)).expect(404);
    for (const search of ['saman', '0771', 'C00001', '1']) {
      const list = await api().get('/customers').query({ search }).set(as(manager, tenantId)).expect(200);
      expect(list.body.data.map((c: { id: string }) => c.id)).toContain(saman);
    }
  });

  it('lets a till save a customer: same number updates, new number gets the next code', async () => {
    const same = await api().post('/sync/customers').set('Authorization', till).send({ name: 'Saman P', phone: '0771234567', deliveryAddress: '5 Lake Rd' }).expect(200);
    expect(same.body).toMatchObject({ id: saman, name: 'Saman P', code: 'C00001', status: 'ACTIVE', marketingConsent: true });
    const fresh = await api().post('/sync/customers').set('Authorization', till).send({ name: 'Nimal', phone: '0712222222' }).expect(200);
    expect(fresh.body.code).toBe('C00002');
    const view = await api().get(`/customers/${fresh.body.id}`).set(as(manager, tenantId)).expect(200);
    expect(view.body.customer.source).toBe('POS');
  });

  it('updates details and writes the audit log', async () => {
    const res = await api().patch(`/customers/${saman}`).set(as(manager, tenantId)).send({ name: 'Saman Perera', notes: 'Likes extra chilli', marketingConsent: false }).expect(200);
    expect(res.body).toMatchObject({ name: 'Saman Perera', notes: 'Likes extra chilli', marketingConsent: false });
    const history = await api().get(`/customers/${saman}/history`).set(as(manager, tenantId)).expect(200);
    expect(history.body[0]).toMatchObject({ action: 'customer.update' });
    expect(history.body[0].detail.fields).toEqual(expect.arrayContaining(['name', 'notes', 'marketingConsent']));
    // The audit log names changed fields; it does not copy the personal data itself.
    expect(JSON.stringify(history.body)).not.toContain('chilli');
  });

  it('links till orders to the customer and counts only paid orders as purchases', async () => {
    const paid = order('0190a000-0000-7000-8000-000000000001', 'T1-000001', { customerName: 'Saman', customerPhone: '+94771234567' });
    const voided = order('0190a000-0000-7000-8000-000000000002', 'T1-000002', { customerId: saman, status: 'VOIDED', paidAt: null });
    const unpaid = order('0190a000-0000-7000-8000-000000000003', 'T1-000003', { customerId: saman, status: 'OPEN', paidAt: null });
    const walkIn = order('0190a000-0000-7000-8000-000000000004', 'T1-000004');
    const res = await api().post('/sync/push').set('Authorization', till).send({ events: [paid, voided, unpaid, walkIn].map(event) }).expect(200);
    expect(res.body.results.map((r: { status: string }) => r.status)).toEqual(['APPLIED', 'APPLIED', 'APPLIED', 'APPLIED']);
    const rows = (await app.get(DataSource).query(`SELECT "receiptNo", "customerId" FROM sales_order WHERE "tenantId" = $1 ORDER BY "receiptNo"`, [tenantId])) as { receiptNo: string; customerId: string | null }[];
    expect(rows.map((r) => r.customerId)).toEqual([saman, saman, saman, null]);

    const profile = await api().get(`/customers/${saman}`).set(as(manager, tenantId)).expect(200);
    expect(profile.body.stats).toMatchObject({ orders: 1, totalSpendMinor: paid.totalMinor, averageOrderMinor: paid.totalMinor });
    expect(profile.body.stats.favouriteProducts[0]).toMatchObject({ name: 'Chicken Fried Rice', quantity: 2 });
    const history = await api().get(`/customers/${saman}/orders`).set(as(manager, tenantId)).expect(200);
    expect(history.body.total).toBe(3);
    expect(history.body.data.filter((o: { countsAsPurchase: boolean }) => o.countsAsPurchase)).toHaveLength(1);
    const list = await api().get('/customers').query({ sort: 'totalSpendMinor' }).set(as(manager, tenantId)).expect(200);
    expect(list.body.data[0]).toMatchObject({ id: saman, orders: 1, totalSpendMinor: paid.totalMinor });
    const repeat = await api().get('/customers').query({ minOrders: 2 }).set(as(manager, tenantId)).expect(200);
    expect(repeat.body.total).toBe(0);
    const forTill = await api().get(`/sync/customers/${saman}/summary`).set('Authorization', till).expect(200);
    expect(forTill.body).toMatchObject({ customerId: saman, source: 'CLOUD', orders: 1, totalSpendMinor: paid.totalMinor });
    expect(forTill.body.favouriteProducts[0].name).toBe('Chicken Fried Rice');
    await api().get('/sync/customers/nosuchcustomer/summary').set('Authorization', till).expect(404);
  });

  it('sums up customers for the dashboard', async () => {
    const res = await api().get('/customers/summary').set(as(manager, tenantId)).expect(200);
    expect(res.body).toMatchObject({ totalCustomers: 2, repeatCustomers: 0, customersWithPurchases: 1, totalPurchases: 1, deactivatedCustomers: 0 });
    expect(res.body.totalSpendMinor).toBe(res.body.averageSpendPerCustomerMinor);
  });

  it('keeps a deactivated customer deactivated when a till saves them again', async () => {
    await api().patch(`/customers/${saman}`).set(as(manager, tenantId)).send({ status: 'INACTIVE' }).expect(200);
    const fromTill = await api().post('/sync/customers').set('Authorization', till).send({ name: 'Saman', phone: '0771234567' }).expect(200);
    expect(fromTill.body.status).toBe('INACTIVE');
    const active = await api().get('/customers').set(as(manager, tenantId)).expect(200);
    expect(active.body.data.map((c: { id: string }) => c.id)).not.toContain(saman);
    await api().patch(`/customers/${saman}`).set(as(manager, tenantId)).send({ status: 'ACTIVE' }).expect(200);
  });

  it('sends tills only the customers changed since their last sync', async () => {
    const all = await api().get('/sync/customers').set('Authorization', till).expect(200);
    expect(all.body.length).toBe(2);
    const latest = all.body.map((c: { updatedAt: string }) => c.updatedAt).sort().pop();
    const none = await api().get('/sync/customers').query({ since: latest }).set('Authorization', till).expect(200);
    expect(none.body).toEqual([]);
  });

  it('follows the role permission list', async () => {
    await api().get('/customers').set(as(cashier, tenantId)).expect(403);
    await api().post('/customers').set(as(cashier, tenantId)).send({ name: 'X', phone: '0713333333' }).expect(403);
    await api().put('/role-permissions/CASHIER').set(as(owner, tenantId)).send({ permissions: ['order.take', 'customer.view'], maxDiscountPercent: 10 }).expect(200);
    await api().get('/customers').set(as(cashier, tenantId)).expect(200);
    await api().post('/customers').set(as(cashier, tenantId)).send({ name: 'X', phone: '0713333333' }).expect(403);
  });

  it('never shows one restaurant another restaurant\'s customers', async () => {
    await api().get(`/customers/${saman}`).set(as(rival, rivalTenantId)).expect(404);
    await api().get(`/customers/${saman}`).set(as(rival, tenantId)).expect(403);
    const theirs = await api().get('/customers').query({ search: '0771234567' }).set(as(rival, rivalTenantId)).expect(200);
    expect(theirs.body.total).toBe(0);
    await api().patch(`/customers/${saman}`).set(as(rival, rivalTenantId)).send({ name: 'Hacked' }).expect(404);
    // The same phone is a different customer in another restaurant.
    await api().post('/customers').set(as(rival, rivalTenantId)).send({ name: 'Saman', phone: '0771234567' }).expect(201);
  });

  it('erases personal data on request (owner only) but keeps the sales', async () => {
    await api().post(`/customers/${saman}/erase`).set(as(manager, tenantId)).expect(403);
    const erased = await api().post(`/customers/${saman}/erase`).set(as(owner, tenantId)).expect(201);
    expect(erased.body).toMatchObject({ name: 'Erased customer', phone: '', email: null, status: 'ERASED', marketingConsent: false });
    const [row] = (await app.get(DataSource).query(`SELECT "customerName", snapshot->>'customerPhone' AS phone, "totalMinor" FROM sales_order WHERE "receiptNo" = 'T1-000001' AND "tenantId" = $1`, [tenantId])) as { customerName: string | null; phone: string | null; totalMinor: string }[];
    expect(row).toMatchObject({ customerName: null, phone: null });
    expect(Number(row!.totalMinor)).toBeGreaterThan(0);
    // The number is free again, and a till sees the erased customer with no data.
    await api().post('/customers').set(as(manager, tenantId)).send({ name: 'New Saman', phone: '0771234567' }).expect(201);
    const forTill = await api().get('/sync/customers').set('Authorization', till).expect(200);
    expect(forTill.body.find((c: { id: string }) => c.id === saman)).toMatchObject({ name: '', phone: '', status: 'ERASED' });
  });
});

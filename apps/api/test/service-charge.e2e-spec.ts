/**
 * Service charge: each branch sets its own rate (0 = none); tills, the online
 * store and kiosks get it; sales, invoices, reports and the accounts show it.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { PosOrder } from '@dineflow/shared-types';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { OrderingModule } from '../src/ordering/ordering.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
import { AccountingModule } from '../src/accounting/accounting.module.js';
import { TaxDocumentsModule } from '../src/tax-documents/tax-documents.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { TenantEntity } from '../src/tenancy/entities/tenant.entity.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { addBranch, as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant, type TestTenant } from './e2e-helpers.js';
import { paidSale, pushEvents } from './sale-helper.js';

runE2e('Service charge (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let t: TestTenant;
  let till: string;
  let slug: string;
  let kottu: string;
  const api = () => request(app.getHttpServer());
  const setCharge = (body: object, branchId = t.branchId) => api().patch(`/branches/${branchId}`).set(as(owner, t.tenantId)).send(body);
  const pulled = async (auth = till) => (await api().get('/sync/pull').set('Authorization', auth).expect(200)).body.settings.serviceCharge;
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const day = at.slice(0, 10);

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, OrderingModule, BackOfficeModule, AccountingModule, TaxDocumentsModule]);
    owner = await makeUser(app, 'sc-owner@example.com');
    t = await setUpTenant(app, owner, 'Service Cafe', 'SC1');
    slug = (await app.get(DataSource).getRepository(TenantEntity).findOneByOrFail({ id: t.tenantId })).slug;
    till = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T1');
    for (const key of ['online_ordering.basic', 'kiosk.basic', 'accounting.integration']) {
      await app.get(EntitlementsService).changeTenantFeature(owner.id, t.tenantId, key, { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    }
    const cat = (await api().post('/menu/categories').set(as(owner, t.tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    kottu = (await api().post('/menu/products').set(as(owner, t.tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Kottu', priceMinor: 150000 }).expect(201)).body.id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('starts at 0% and each branch sets its own rate', async () => {
    expect(await pulled()).toEqual({ basisPoints: 0, channels: ['DINE_IN'] });
    await setCharge({ serviceChargeBp: 1000 }).expect(200);
    expect(await pulled()).toEqual({ basisPoints: 1000, channels: ['DINE_IN'] });
    const other = await addBranch(app, owner, t, 'SC2');
    expect(await pulled(await pairTerminal(app, owner, t.tenantId, other, 'T1'))).toEqual({ basisPoints: 0, channels: ['DINE_IN'] });
  });

  it('refuses rates that make no sense, and other people', async () => {
    for (const bad of [{ serviceChargeBp: -1 }, { serviceChargeBp: 10_000 }, { serviceChargeBp: 10.5 }, { serviceChargeChannels: ['DRIVE_IN'] }]) await setCharge(bad).expect(400);
    const stranger = await makeUser(app, 'sc-stranger@example.com');
    await api().patch(`/branches/${t.branchId}`).set(as(stranger, t.tenantId)).send({ serviceChargeBp: 0 }).expect(403);
    expect(await pulled()).toMatchObject({ basisPoints: 1000 });
  });

  it('kiosk orders to eat here get it, takeaway does not until the branch says so', async () => {
    const kiosk = (await api().post(`/branches/${t.branchId}/ordering-devices`).set(as(owner, t.tenantId)).send({ kind: 'KIOSK', name: 'Kiosk' }).expect(201)).body.token as string;
    const place = async (channel: string) => (await api().post('/ordering-device/orders').set('Authorization', `Bearer ${kiosk}`).send({ channel, lines: [{ productId: kottu, quantity: 1 }] }).expect(201)).body.totalMinor;
    expect((await api().get('/ordering-device').set('Authorization', `Bearer ${kiosk}`).expect(200)).body.serviceCharge).toEqual({ basisPoints: 1000, channels: ['DINE_IN'] });
    expect(await place('DINE_IN')).toBe(165000);
    expect(await place('TAKEAWAY')).toBe(150000);
    const [first] = (await api().get('/terminals/me/incoming-orders').set('Authorization', till).expect(200)).body;
    expect(first).toMatchObject({ totalMinor: 165000, serviceChargeMinor: 15000 });
  });

  it('online: the smallest order counts the items, not the service charge', async () => {
    await setCharge({ serviceChargeChannels: ['DINE_IN', 'TAKEAWAY'] }).expect(200);
    const open = (minOrderMinor: number) => api().put(`/branches/${t.branchId}/ordering-settings`).set(as(owner, t.tenantId)).send({ onlineEnabled: true, pickupEnabled: true, deliveryEnabled: false, minOrderMinor, prepMinutes: 20 }).expect(200);
    const place = () => api().post(`/public/order/${slug}/sc1/orders`).send({ channel: 'TAKEAWAY', customerName: 'Ruwan', customerPhone: '0771234567', lines: [{ productId: kottu, quantity: 1 }] });
    await open(160000);
    await place().expect(400);
    await open(0);
    const placed = (await place().expect(201)).body;
    expect(placed.totalMinor).toBe(165000);
    expect((await api().get(`/public/order/track/${placed.trackingToken}`)).body).toMatchObject({ totalMinor: 165000, serviceChargeMinor: 15000 });
  });

  it('a sale with a service charge agrees with the cloud, and the tax invoice adds up to the bill', async () => {
    const charge = { basisPoints: 1000, netMinor: 0, taxMinor: 0, totalMinor: 0 };
    const o = paidSale(1, [{ productId: kottu, name: 'Kottu', quantity: 2, unitPriceMinor: 150000 }], at, {
      channel: 'DINE_IN',
      serviceCharge: charge,
      invoiceRequest: { kind: 'TAX_INVOICE', buyerTin: '987654321', buyerName: 'Lanka Traders', buyerAddress: '10 Galle Road, Colombo', requestedBy: 'staff0000001', requestedAt: at },
    } as Partial<PosOrder>);
    // 3,000.00 + 300.00 = 3,300.00; tax on the charge = 300 x 18/118 = 45.76
    expect(o).toMatchObject({ totalMinor: 330000, serviceCharge: { totalMinor: 30000 } });
    // The till's figure for the charge alone is wrong: kept, but flagged.
    const wrong = { ...paidSale(2, [{ productId: kottu, name: 'Kottu', quantity: 1, unitPriceMinor: 150000 }], at, { channel: 'DINE_IN', serviceCharge: charge }), serviceCharge: { ...charge, totalMinor: 1 } };
    const res = await api().post('/sync/push').set('Authorization', till).send({ events: pushEvents([o, wrong], 'sc') }).expect(200);
    expect(res.body.results.map((r: { status: string }) => r.status)).toEqual(['APPLIED', 'APPLIED']);
    const rows = (await app.get(DataSource).query(`SELECT "taxCheck" FROM sales_order ORDER BY "receiptNo"`)) as { taxCheck: string }[];
    expect(rows.map((r) => r.taxCheck)).toEqual(['OK', 'MISMATCH']);

    const docs = (await api().get(`/sync/documents?posOrderId=${o.id}`).set('Authorization', till).expect(200)).body.documents;
    expect(docs).toHaveLength(1);
    expect(docs[0].lines.map((l: { description: string; totalMinor: number }) => [l.description, l.totalMinor])).toEqual([['Kottu', 300000], ['Service charge 10%', 30000]]);
    expect(docs[0]).toMatchObject({ totalMinor: o.totalMinor, taxMinor: o.taxMinor, netMinor: o.netMinor });
  });

  it('shows in the sales report and has its own line in the accounts, still balanced', async () => {
    const good = paidSale(3, [{ productId: kottu, name: 'Kottu', quantity: 1, unitPriceMinor: 150000 }], at, { channel: 'DINE_IN', serviceCharge: { basisPoints: 1000, netMinor: 0, taxMinor: 0, totalMinor: 0 } });
    await api().post('/sync/push').set('Authorization', till).send({ events: pushEvents([good], 'sc3') }).expect(200);
    const report = (await api().get(`/reports/sales?from=${good.businessDate}&to=${good.businessDate}&branchId=${t.branchId}`).set(as(owner, t.tenantId)).expect(200)).body;
    expect(report.serviceChargeMinor).toBe(30000 + 1 + 15000);
    const j = (await api().get(`/accounting/journal?from=${day}&to=${day}`).set(as(owner, t.tenantId)).expect(200)).body;
    expect(j.totals.debitMinor).toBe(j.totals.creditMinor);
    const credit = (key: string) => j.entries[0].lines.find((l: { key: string }) => l.key === key)?.creditMinor;
    // Net of VAT: 300.00 -> 254.24 and 150.00 -> 127.12
    expect(credit('SERVICE_CHARGE')).toBe(25424 + 12712);
  });
});

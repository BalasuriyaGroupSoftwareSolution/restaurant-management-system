/**
 * Phase 2, KDS: kitchen stations (names and target times that reach the
 * tills at check-in) and the kitchen report from the tickets in synced
 * orders. Stations need the KDS module, the report the KDS analytics one.
 * Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { orderTaxInput, type KitchenTicket, type PosOrder, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { KitchenModule } from '../src/kitchen/kitchen.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `kd-key-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const uuid = (n: number) => `01938a6e-0000-7000-8000-${String(720000000000 + n)}`;

runE2e('Kitchen stations and kitchen report (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let profileId: string;
  let rivalTenant: string;
  let till: string;
  let rice: string;
  const api = () => request(app.getHttpServer());
  const today = new Date().toISOString().slice(0, 10);

  const ticket = (station: string, mins: number | null, kind: 'NEW' | 'CANCEL' = 'NEW'): KitchenTicket => {
    const made = new Date(Date.now() - 60 * 60_000);
    return { id: key().slice(-20), station, number: 1, kind, status: mins === null ? 'NEW' : 'DONE', lineIds: [], createdAt: made.toISOString(), startedAt: null, readyAt: mins === null ? null : new Date(made.getTime() + mins * 60_000).toISOString(), doneAt: null };
  };

  const order = (n: number, tickets: KitchenTicket[]): PosOrder => {
    const at = new Date().toISOString();
    const base: PosOrder = {
      id: uuid(n), receiptNo: `T1-${String(n).padStart(6, '0')}`, status: 'PAID', channel: 'TAKEAWAY', tableLabel: null, guests: null, customerId: null, customerName: null, customerPhone: null, deliveryAddress: null, note: null, orderDiscount: null,
      netMinor: 0, taxMinor: 0, totalMinor: 0, discountMinor: 0, taxBreakdown: [], packVersion: SRI_LANKA_PACK.version, businessDate: today, openedBy: 'staff0000001', openedAt: at, updatedAt: at, version: 3, voidReason: null, payments: [], paidAt: at, shiftId: null,
      kitchenTickets: tickets,
      lines: [{ id: `${uuid(n).slice(0, -2)}r1`, position: 1, productId: rice, variantId: null, name: 'Fried rice', variantName: null, modifiers: [], quantity: 1, unitPriceMinor: 135000, priceMode: 'INCLUSIVE', taxCategory: 'STANDARD', unitCode: 'PLATE', kitchenStation: 'GRILL', note: null, lineDiscountMinor: 0, taxMinor: 0, totalMinor: 0, sentAt: at, voidedAt: null, voidReason: null }],
      promotions: null, loyalty: null,
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
  };
  const push = async (o: PosOrder) => {
    const events: SyncPushEvent[] = [{ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);
    expect(res.body.results[0]).toMatchObject({ status: 'APPLIED' });
  };

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, SyncModule, KitchenModule]);
    owner = await makeUser(app, 'kd-owner@example.com');
    cashier = await makeUser(app, 'kd-cashier@example.com');
    rival = await makeUser(app, 'kd-rival@example.com');
    const t = await setUpTenant(app, owner, 'Kitchen Cafe', 'KC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    profileId = t.profileId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    const category = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ name: 'Fried rice', priceMinor: 135000, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', categoryId: category, kitchenStation: 'GRILL' }).expect(201)).body.id;
    rivalTenant = (await setUpTenant(app, rival, 'Rival Cafe', 'RV1')).tenantId;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('managers make stations; codes are upper case and unique; the till gets them at check-in', async () => {
    await api().post('/kitchen-stations').set(as(cashier, tenantId)).send({ code: 'grill', name: 'Grill' }).expect(403);
    await api().post('/kitchen-stations').set(as(owner, tenantId)).send({ code: 'grill!', name: 'Grill' }).expect(400);
    await api().post('/kitchen-stations').set(as(owner, tenantId)).send({ code: 'grill', name: 'Grill', branchIds: ['nope12345678'] }).expect(400);
    const grill = (await api().post('/kitchen-stations').set(as(owner, tenantId)).send({ code: 'grill', name: 'Grill', targetMinutes: 12 }).expect(201)).body;
    expect(grill).toMatchObject({ code: 'GRILL', targetMinutes: 12 });
    await api().post('/kitchen-stations').set(as(owner, tenantId)).send({ code: 'GRILL', name: 'Again' }).expect(409);
    const bar = (await api().post('/kitchen-stations').set(as(owner, tenantId)).send({ code: 'bar', name: 'Bar', targetMinutes: 5, sortOrder: 1 }).expect(201)).body;
    await api().patch(`/kitchen-stations/${bar.id}`).set(as(rival, rivalTenant)).send({ code: 'BAR', name: 'Mine' }).expect(404);

    const me = (await api().get('/terminals/me').set('Authorization', till).expect(200)).body;
    expect(me.kitchenStations).toEqual([
      { code: 'GRILL', name: 'Grill', targetMinutes: 12 },
      { code: 'BAR', name: 'Bar', targetMinutes: 5 },
    ]);
    // Only at another branch: this till no longer gets it. Archived: gone everywhere.
    const other = (await api().post('/branches').set(as(owner, tenantId)).send({ name: 'Kandy', code: 'KC2', address: '1 Hill Street, Kandy', taxProfileId: profileId }).expect(201)).body.id;
    await api().patch(`/kitchen-stations/${bar.id}`).set(as(owner, tenantId)).send({ code: 'BAR', name: 'Bar', targetMinutes: 5, branchIds: [other] }).expect(200);
    expect((await api().get('/terminals/me').set('Authorization', till).expect(200)).body.kitchenStations.map((s: { code: string }) => s.code)).toEqual(['GRILL']);
    await api().delete(`/kitchen-stations/${bar.id}`).set(as(owner, tenantId)).expect(204);
    expect((await api().get('/kitchen-stations').set(as(owner, tenantId)).expect(200)).body.map((s: { code: string }) => s.code)).toEqual(['GRILL']);
    expect((await api().get('/kitchen-stations').set(as(rival, rivalTenant)).expect(200)).body).toEqual([]);
  });

  it('the kitchen report needs KDS analytics and counts prep time and late tickets per station', async () => {
    await push(order(1, [ticket('GRILL', 8), ticket('BAR', 3)]));
    await push(order(2, [ticket('GRILL', 20), ticket('GRILL', null, 'CANCEL')]));
    await push(order(3, [ticket('GRILL', null)]));
    const q = `/reports/kitchen?from=${today}&to=${today}`;
    await api().get(q).set(as(owner, tenantId)).expect(403); // Enterprise module, not on the Professional trial
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'kds.analytics', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    await api().get(q).set(as(cashier, tenantId)).expect(403);
    const r = (await api().get(q).set(as(owner, tenantId)).expect(200)).body;
    expect(r.totals).toMatchObject({ tickets: 4, timed: 3, late: 1, cancelled: 1 });
    expect(r.stations.find((s: { station: string }) => s.station === 'GRILL')).toMatchObject({ name: 'Grill', targetMinutes: 12, tickets: 3, timed: 2, avgPrepSeconds: 840, late: 1, cancelled: 1 });
    expect(r.stations.find((s: { station: string }) => s.station === 'BAR')).toMatchObject({ name: 'BAR', late: 0 });
    await api().get(`/reports/kitchen?from=${today}`).set(as(owner, tenantId)).expect(400);
  });
});

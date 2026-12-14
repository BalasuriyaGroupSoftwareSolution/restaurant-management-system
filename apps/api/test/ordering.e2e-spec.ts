/**
 * Phase 6: the online store, kiosks and waiter phones place orders; a till
 * takes them in (or declines); customers follow their order; deliveries go
 * on the board with a driver and the cash collected. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { OrderingModule } from '../src/ordering/ordering.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { TenantEntity } from '../src/tenancy/entities/tenant.entity.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Online store, kiosk, waiter and delivery (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let rivalTenant: string;
  let till: string;
  let slug: string;
  let kottu: string;
  let large: string;
  let cheese: string;
  let waiterStaff: string;
  let zone: string;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, AuditModule, OrderingModule]);
    owner = await makeUser(app, 'ord-owner@example.com');
    rival = await makeUser(app, 'ord-rival@example.com');
    const t = await setUpTenant(app, owner, 'Order Cafe', 'OR1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    slug = (await app.get(DataSource).getRepository(TenantEntity).findOneByOrFail({ id: tenantId })).slug;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    for (const key of ['online_ordering.basic', 'delivery.basic', 'kiosk.basic', 'waiter.basic']) {
      await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, key, { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    }
    rivalTenant = (await setUpTenant(app, rival, 'Rival Order', 'RO1')).tenantId;
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    const group = (await api().post('/menu/modifier-groups').set(as(owner, tenantId)).send({ name: 'Extras', minSelect: 0, maxSelect: 2, modifiers: [{ name: 'Cheese', priceMinor: 20000 }] }).expect(201)).body;
    cheese = group.modifiers[0].id;
    const p = (await api()
      .post('/menu/products')
      .set(as(owner, tenantId))
      .send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Kottu', priceMinor: 100000, modifierGroupIds: [group.id], variants: [{ name: 'Large', priceMinor: 150000 }, { name: 'Regular', priceMinor: 100000 }] })
      .expect(201)).body;
    kottu = p.id;
    large = p.variants.find((v: { name: string }) => v.name === 'Large').id;
    waiterStaff = (await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Nimali', role: 'WAITER' }).expect(201)).body.id;
    await api().put(`/staff/${waiterStaff}/pin`).set(as(owner, tenantId)).send({ pin: '4826' }).expect(204);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('online store: closed until switched on, prices from the menu, smallest order, delivery areas', async () => {
    const store = `/public/order/${slug}/or1`;
    await api().get(store).expect(404);
    await api().put(`/branches/${branchId}/ordering-settings`).set(as(owner, tenantId)).send({ onlineEnabled: true, pickupEnabled: true, deliveryEnabled: true, minOrderMinor: 120000, prepMinutes: 25, customerNote: 'Call when outside' }).expect(200);
    zone = (await api().post(`/branches/${branchId}/delivery-zones`).set(as(owner, tenantId)).send({ name: 'Colombo 3', areas: 'Kollupitiya', feeMinor: 30000, minOrderMinor: 150000 }).expect(201)).body.id;
    const info = (await api().get(store).expect(200)).body;
    expect(info).toMatchObject({ restaurant: 'Order Cafe', pickup: true, delivery: true, prepMinutes: 25, zones: [expect.objectContaining({ name: 'Colombo 3', feeMinor: 30000 })] });
    expect(info.menu.products[0]).not.toHaveProperty('sku');

    const base = { customerName: 'Ruwan', customerPhone: '+94 77 123 4567' };
    // Below the smallest order (one regular kottu, 1000.00 < 1200.00).
    const reg = info.menu.products[0].variants.find((v: { name: string }) => v.name === 'Regular').id;
    await api().post(`${store}/orders`).send({ ...base, channel: 'TAKEAWAY', lines: [{ productId: kottu, variantId: reg, quantity: 1 }] }).expect(400);
    await api().post(`${store}/orders`).send({ ...base, channel: 'TAKEAWAY', lines: [{ productId: kottu, quantity: 1 }] }).expect(400); // needs a size
    // The store page sends the robot-check token and the empty hidden field with every order.
    const pickup = (await api().post(`${store}/orders`).send({ ...base, website: '', captchaToken: 'e2e-token', channel: 'TAKEAWAY', lines: [{ productId: kottu, variantId: large, modifierIds: [cheese], quantity: 1, note: 'Spicy' }] }).expect(201)).body;
    expect(pickup).toMatchObject({ number: 'O-1', totalMinor: 170000, deliveryFeeMinor: 0 });
    await api().post(`${store}/orders`).send({ ...base, channel: 'DELIVERY', deliveryAddress: '5 Galle Road', lines: [{ productId: kottu, variantId: large, quantity: 1 }] }).expect(400); // no area
    const delivery = (await api().post(`${store}/orders`).send({ ...base, channel: 'DELIVERY', deliveryAddress: '5 Galle Road', deliveryZoneId: zone, lines: [{ productId: kottu, variantId: large, quantity: 2 }] }).expect(201)).body;
    expect(delivery).toMatchObject({ number: 'O-2', totalMinor: 300000, deliveryFeeMinor: 30000 });

    expect((await api().get(`/public/order/track/${pickup.trackingToken}`).expect(200)).body).toMatchObject({ number: 'O-1', stage: 'WAITING', lines: [expect.objectContaining({ name: 'Kottu', variantName: 'Large', modifiers: ['Cheese'] })] });
    await api().get('/public/order/track/nope').expect(404);

    // The till sees both and takes them in.
    const inbox = (await api().get('/terminals/me/incoming-orders').set('Authorization', till).expect(200)).body;
    expect(inbox.map((o: { number: string }) => o.number)).toEqual(['O-1', 'O-2']);
    const [o1, o2] = inbox;
    await api().post(`/terminals/me/incoming-orders/${o1.id}/accept`).set('Authorization', till).send({ posOrderId: '01938a70-0000-7000-8000-0000000000a1', receiptNo: 'T1-000001' }).expect(200);
    await api().post(`/terminals/me/incoming-orders/${o1.id}/accept`).set('Authorization', till).send({ posOrderId: '01938a70-0000-7000-8000-0000000000a1', receiptNo: 'T1-000001' }).expect(200); // again: fine
    await api().post(`/terminals/me/incoming-orders/${o1.id}/reject`).set('Authorization', till).send({ reason: 'x' }).expect(409);
    expect((await api().get(`/public/order/track/${pickup.trackingToken}`).expect(200)).body.stage).toBe('PREPARING');
    await api().post(`/terminals/me/incoming-orders/${o2.id}/accept`).set('Authorization', till).send({ posOrderId: '01938a70-0000-7000-8000-0000000000a2', receiptNo: 'T1-000002' }).expect(200);

    // Delivery: on the board, a driver takes it, cash collected.
    const board = (await api().get(`/branches/${branchId}/delivery-jobs`).set(as(owner, tenantId)).expect(200)).body;
    expect(board.jobs).toEqual([expect.objectContaining({ receiptNo: 'T1-000002', status: 'WAITING', feeMinor: 30000, collectMinor: 330000, online: true })]);
    const job = board.jobs[0].id;
    const driver = (await api().post('/drivers').set(as(owner, tenantId)).send({ name: 'Sunil', phone: '0771234567' }).expect(201)).body.id;
    await api().post(`/delivery-jobs/${job}/status`).set(as(owner, tenantId)).send({ status: 'DELIVERED' }).expect(409);
    await api().post(`/delivery-jobs/${job}/status`).set(as(owner, tenantId)).send({ status: 'ASSIGNED', driverId: driver }).expect(200);
    await api().post(`/delivery-jobs/${job}/status`).set(as(owner, tenantId)).send({ status: 'PICKED_UP' }).expect(200);
    expect((await api().get(`/public/order/track/${delivery.trackingToken}`).expect(200)).body.stage).toBe('ON_THE_WAY');
    await api().post(`/delivery-jobs/${job}/status`).set(as(owner, tenantId)).send({ status: 'DELIVERED', collectedMinor: 320000 }).expect(200);
    expect((await api().get(`/public/order/track/${delivery.trackingToken}`).expect(200)).body.stage).toBe('COMPLETED');
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const rep = (await api().get(`/reports/delivery?from=${yesterday}&to=${tomorrow}`).set(as(owner, tenantId)).expect(200)).body;
    expect(rep).toMatchObject({ delivered: 1, feesMinor: 30000, collectedMinor: 320000, shortMinor: 10000, byDriver: [expect.objectContaining({ name: 'Sunil', delivered: 1, shortMinor: 10000 })] });
    expect(today).toBeTruthy();
  });

  it('kiosk and waiter phones: one-time link, waiter PIN with lockout, the till declines with a reason', async () => {
    const kiosk = (await api().post(`/branches/${branchId}/ordering-devices`).set(as(owner, tenantId)).send({ kind: 'KIOSK', name: 'Front kiosk' }).expect(201)).body;
    const waiter = (await api().post(`/branches/${branchId}/ordering-devices`).set(as(owner, tenantId)).send({ kind: 'WAITER', name: 'Phone 1' }).expect(201)).body;
    const K = `Bearer ${kiosk.token}`;
    const W = `Bearer ${waiter.token}`;
    const info = (await api().get('/ordering-device').set('Authorization', W).expect(200)).body;
    expect(info).toMatchObject({ kind: 'WAITER', branch: expect.any(String), staff: [{ id: waiterStaff, name: 'Nimali' }] });
    expect((await api().get('/ordering-device').set('Authorization', K).expect(200)).body.staff).toEqual([]);
    await api().get('/ordering-device').set('Authorization', 'Bearer nope').expect(401);

    const k1 = (await api().post('/ordering-device/orders').set('Authorization', K).send({ channel: 'TAKEAWAY', customerName: 'Amal', lines: [{ productId: kottu, variantId: large, quantity: 1 }] }).expect(201)).body;
    expect(k1.number).toBe('K-3');
    await api().post('/ordering-device/orders').set('Authorization', K).send({ channel: 'DELIVERY', lines: [{ productId: kottu, variantId: large, quantity: 1 }] }).expect(400);

    // Waiter: PIN on every order; a table for eat-in.
    await api().post('/ordering-device/sign-in').set('Authorization', W).send({ staffId: waiterStaff, pin: '4826' }).expect(200);
    await api().post('/ordering-device/orders').set('Authorization', W).send({ staffId: waiterStaff, pin: '4826', channel: 'DINE_IN', lines: [{ productId: kottu, variantId: large, quantity: 1 }] }).expect(400);
    const w1 = (await api().post('/ordering-device/orders').set('Authorization', W).send({ staffId: waiterStaff, pin: '4826', channel: 'DINE_IN', tableLabel: 'T4', lines: [{ productId: kottu, variantId: large, quantity: 2 }] }).expect(201)).body;
    expect(w1.number).toBe('W-4');
    for (let i = 0; i < 4; i++) await api().post('/ordering-device/sign-in').set('Authorization', W).send({ staffId: waiterStaff, pin: '0000' }).expect(401);
    await api().post('/ordering-device/sign-in').set('Authorization', W).send({ staffId: waiterStaff, pin: '0000' }).expect(401);
    await api().post('/ordering-device/sign-in').set('Authorization', W).send({ staffId: waiterStaff, pin: '4826' }).expect(403); // locked

    const inbox = (await api().get('/terminals/me/incoming-orders').set('Authorization', till).expect(200)).body;
    expect(inbox.map((o: { number: string; tableLabel: string | null }) => [o.number, o.tableLabel])).toEqual([
      ['K-3', null],
      ['W-4', 'T4'],
    ]);
    await api().post(`/terminals/me/incoming-orders/${inbox[0].id}/reject`).set('Authorization', till).send({ reason: 'Kitchen closed' }).expect(204);
    expect((await api().get('/ordering-device/orders').set('Authorization', K).expect(200)).body[0]).toMatchObject({ number: 'K-3', stage: 'DECLINED', reason: 'Kitchen closed' });

    // Portal list; other tenants cannot see or remove any of it.
    const listed = (await api().get(`/branches/${branchId}/incoming-orders`).set(as(owner, tenantId)).expect(200)).body;
    expect(listed.map((o: { number: string }) => o.number)).toEqual(['W-4', 'K-3', 'O-2', 'O-1']);
    await api().delete(`/ordering-devices/${kiosk.id}`).set(as(rival, rivalTenant)).expect(404);
    await api().get(`/branches/${branchId}/incoming-orders`).set(as(rival, rivalTenant)).expect(404);
    await api().delete(`/ordering-devices/${kiosk.id}`).set(as(owner, tenantId)).expect(204);
    await api().get('/ordering-device').set('Authorization', K).expect(401);
  });
});

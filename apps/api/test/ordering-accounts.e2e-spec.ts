/**
 * Online store extras: customer accounts by emailed code, orders for later
 * that reach the till shortly before they are made, and vouchers and points
 * checked when ordering and handed to the till to apply. Real PostgreSQL;
 * email is captured by a fake EmailService.
 */
import { Global, Module, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ThrottlerStorage } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import { PromotionsModule } from '../src/promotions/promotions.module.js';
import { LoyaltyModule } from '../src/loyalty/loyalty.module.js';
import { VouchersModule } from '../src/vouchers/vouchers.module.js';
import { OrderingModule } from '../src/ordering/ordering.module.js';
import { EmailService } from '../src/email/email.service.js';
import type { EmailMessage } from '../src/email/interfaces/email-message.interface.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { TenantEntity } from '../src/tenancy/entities/tenant.entity.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

const outbox: EmailMessage[] = [];
class FakeEmail {
  async send(m: EmailMessage) {
    outbox.push(m);
  }
}
@Global()
@Module({ providers: [{ provide: EmailService, useClass: FakeEmail }], exports: [EmailService] })
class FakeEmailModule {}

runE2e('Online accounts, orders for later, vouchers and points (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let tenantId: string;
  let branchId: string;
  let slug: string;
  let till: string;
  let kottu: string;
  let token: string;
  let customerId: string;
  const api = () => request(app.getHttpServer());
  const store = () => `/public/order/${slug}/oa1`;
  const lastCode = () => /(\d{6}) is your/.exec(outbox[outbox.length - 1]!.subject)![1]!;
  const base = { customerName: 'Ruwan', customerPhone: '+94 77 555 1234', channel: 'TAKEAWAY' as const };
  const lines = (q = 1) => [{ productId: kottu, quantity: q }];
  /** The store allows five orders a minute from one address; these tests place more. */
  const unthrottle = () => {
    const st = app.get(ThrottlerStorage) as unknown as { storage: Map<string, unknown>; hitExpirations: Map<string, unknown> };
    st.storage.clear();
    st.hitExpirations.clear();
  };

  beforeAll(async () => {
    app = await createTestApp([FakeEmailModule, TenancyModule, CatalogModule, SyncModule, AuditModule, CustomersModule, PromotionsModule, LoyaltyModule, VouchersModule, OrderingModule]);
    owner = await makeUser(app, 'oa-owner@example.com');
    const t = await setUpTenant(app, owner, 'Account Cafe', 'OA1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    slug = (await app.get(DataSource).getRepository(TenantEntity).findOneByOrFail({ id: tenantId })).slug;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    for (const key of ['online_ordering.basic', 'voucher.basic', 'loyalty.basic']) await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, key, { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    kottu = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Kottu', priceMinor: 100000 }).expect(201)).body.id;
    await api().put(`/branches/${branchId}/ordering-settings`).set(as(owner, tenantId)).send({ onlineEnabled: true, pickupEnabled: true, deliveryEnabled: false, minOrderMinor: 0, prepMinutes: 20 }).expect(200);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('customers sign in with an emailed code; new ones give a name and phone; a saved phone is not taken over', async () => {
    await api().post(`/public/order/account/${slug}/code`).send({ email: 'not-an-email' }).expect(400);
    await api().post(`/public/order/account/${slug}/code`).send({ email: 'Ruwan@Example.com' }).expect(200);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.recipients).toEqual(['ruwan@example.com']);
    const code = lastCode();
    await api().post(`/public/order/account/${slug}/verify`).send({ email: 'ruwan@example.com', code: code === '000000' ? '111111' : '000000' }).expect(401);
    // First time: name and phone are needed.
    expect((await api().post(`/public/order/account/${slug}/verify`).send({ email: 'ruwan@example.com', code }).expect(428)).body.code).toBe('NEW_CUSTOMER');
    // A phone number saved for another customer is refused.
    await api().post('/customers').set(as(owner, tenantId)).send({ name: 'Someone Else', phone: '0771112222' }).expect(201);
    await api().post(`/public/order/account/${slug}/verify`).send({ email: 'ruwan@example.com', code, name: 'Ruwan', phone: '077 111 2222' }).expect(409);
    const ok = (await api().post(`/public/order/account/${slug}/verify`).send({ email: 'ruwan@example.com', code, name: 'Ruwan', phone: '077 555 1234', marketingConsent: true }).expect(200)).body;
    expect(ok).toMatchObject({ customer: { name: 'Ruwan', email: 'ruwan@example.com', marketingConsent: true }, loyalty: null });
    token = ok.token;
    // The code works once.
    await api().post(`/public/order/account/${slug}/verify`).send({ email: 'ruwan@example.com', code }).expect(401);
    const me = (await api().get(`/public/order/account/${slug}`).set('Authorization', `Bearer ${token}`).expect(200)).body;
    expect(me).toMatchObject({ customer: { name: 'Ruwan' }, orders: [] });
    customerId = (await app.get(DataSource).query(`SELECT id FROM customer WHERE "tenantId" = $1 AND email = $2`, [tenantId, 'ruwan@example.com']))[0].id;
    // Signing in again finds the same customer without asking for the phone.
    await api().post(`/public/order/account/${slug}/code`).send({ email: 'ruwan@example.com' }).expect(200);
    const again = (await api().post(`/public/order/account/${slug}/verify`).send({ email: 'ruwan@example.com', code: lastCode() }).expect(200)).body;
    expect(again.customer.name).toBe('Ruwan');
    await api().post(`/public/order/account/${slug}/sign-out`).set('Authorization', `Bearer ${again.token}`).expect(200);
    await api().get(`/public/order/account/${slug}`).set('Authorization', `Bearer ${again.token}`).expect(401);
    await api().get(`/public/order/account/${slug}`).expect(401);
    await api().put(`/public/order/account/${slug}`).set('Authorization', `Bearer ${token}`).send({ marketingConsent: false }).expect(200);
  });

  it('orders for later: only when switched on, within the allowed days, and the till sees them shortly before', async () => {
    unthrottle();
    const later = new Date(Date.now() + 3 * 3600_000).toISOString();
    await api().post(`${store()}/orders`).send({ ...base, lines: lines(), scheduledFor: later }).expect(400);
    await api().put(`/branches/${branchId}/ordering-settings`).set(as(owner, tenantId)).send({ onlineEnabled: true, pickupEnabled: true, deliveryEnabled: false, minOrderMinor: 0, prepMinutes: 20, scheduledEnabled: true, maxDaysAhead: 2 }).expect(200);
    expect((await api().get(store()).expect(200)).body.scheduled).toEqual({ maxDaysAhead: 2 });
    await api().post(`${store()}/orders`).send({ ...base, lines: lines(), scheduledFor: new Date(Date.now() + 10 * 60_000).toISOString() }).expect(400); // sooner than the kitchen needs
    await api().post(`${store()}/orders`).send({ ...base, lines: lines(), scheduledFor: new Date(Date.now() + 3 * 86_400_000).toISOString() }).expect(400); // too far ahead
    const o = (await api().post(`${store()}/orders`).set('Authorization', `Bearer ${token}`).send({ ...base, lines: lines(), scheduledFor: later }).expect(201)).body;
    expect(o.scheduledFor).toBe(later);
    expect((await api().get(`/public/order/track/${o.trackingToken}`).expect(200)).body).toMatchObject({ stage: 'SCHEDULED', scheduledFor: later });
    const now = (await api().post(`${store()}/orders`).send({ ...base, lines: lines() }).expect(201)).body;
    const inbox = (await api().get('/terminals/me/incoming-orders').set('Authorization', till).expect(200)).body;
    expect(inbox.map((x: { number: string }) => x.number)).toEqual([now.number]); // the order for later is not there yet
    // Move it to 30 minutes from now: inside 20 minutes' prep plus the lead time.
    await app.get(DataSource).query(`UPDATE incoming_order SET "scheduledFor" = now() + interval '30 minutes' WHERE "tenantId" = $1 AND number = $2`, [tenantId, Number(o.number.slice(2))]);
    const inbox2 = (await api().get('/terminals/me/incoming-orders').set('Authorization', till).expect(200)).body;
    expect(inbox2.map((x: { number: string }) => x.number).sort()).toEqual([now.number, o.number].sort());
    expect(inbox2.find((x: { number: string }) => x.number === o.number)).toMatchObject({ customerId, scheduledFor: expect.any(String) });
    // The signed-in customer sees their order.
    const me = (await api().get(`/public/order/account/${slug}`).set('Authorization', `Bearer ${token}`).expect(200)).body;
    expect(me.orders.map((x: { number: string }) => x.number)).toEqual([o.number]);
  });

  it('vouchers and points are checked when ordering and handed to the till', async () => {
    const c = (await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send({ name: 'Gift 500', kind: 'STORED_VALUE', purpose: 'GIFT', funding: 'PREPAID', faceValueMinor: 50000, offlinePolicy: 'LIMITED', offlineLimitMinor: 20000, codePrefix: 'gift' }).expect(201)).body;
    await api().post(`/vouchers/campaigns/${c.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
    const gift = (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({}).expect(201)).body;

    const check = (code: string) => api().post(`${store()}/voucher-check`).send({ code, lines: lines(2) }).expect(200);
    expect((await check('GIFT-NOPE')).body.ok).toBe(false);
    expect((await check(gift.code)).body).toMatchObject({ ok: true, kind: 'STORED_VALUE', applyMinor: 50000, campaignName: 'Gift 500' });
    unthrottle();
    const bad = await api().post(`${store()}/orders`).send({ ...base, lines: lines(), voucherCode: 'GIFT-NOPE' });
    expect([bad.status, bad.body.message]).toEqual([400, expect.any(String)]);
    unthrottle();
    const withVoucher = (await api().post(`${store()}/orders`).send({ ...base, lines: lines(2), voucherCode: gift.code.toLowerCase() }).expect(201)).body;
    expect(withVoucher.voucherCode).toBe(gift.code);

    // Points need an account, the programme on, enough points, at least the minimum and no more than the share allowed.
    await api().post(`${store()}/orders`).send({ ...base, lines: lines(), usePoints: 100 }).expect(400);
    const auth = { Authorization: `Bearer ${token}` };
    await api().post(`${store()}/orders`).set(auth).send({ ...base, lines: lines(), usePoints: 100 }).expect(400); // programme off
    await api().put('/loyalty').set(as(owner, tenantId)).send({ enabled: true, spendPerPointMinor: 10000, pointValueMinor: 100, minRedeemPoints: 50, maxRedeemBp: 5000, tiers: [] }).expect(200);
    await app.get(DataSource).query(`INSERT INTO loyalty_account (id, "tenantId", "customerId", points) VALUES ('oa-acct-1', $1, $2, 800)`, [tenantId, customerId]);
    expect((await api().get(`/public/order/account/${slug}`).set(auth).expect(200)).body.loyalty).toMatchObject({ points: 800, pointValueMinor: 100, minRedeemPoints: 50 });
    unthrottle();
    await api().post(`${store()}/orders`).set(auth).send({ ...base, lines: lines(), usePoints: 900 }).expect(400); // more than they have
    await api().post(`${store()}/orders`).set(auth).send({ ...base, lines: lines(), usePoints: 10 }).expect(400); // under the minimum
    expect((await api().post(`${store()}/orders`).set(auth).send({ ...base, lines: lines(), usePoints: 600 }).expect(400)).body.message).toContain('up to 500.00'); // half of 1000.00
    const withPoints = (await api().post(`${store()}/orders`).set(auth).send({ ...base, lines: lines(), usePoints: 500 }).expect(201)).body;
    expect(withPoints).toMatchObject({ pointsToRedeem: 500, pointsValueMinor: 50000 });

    const inbox = (await api().get('/terminals/me/incoming-orders').set('Authorization', till).expect(200)).body;
    expect(inbox.find((x: { number: string }) => x.number === withVoucher.number)).toMatchObject({ voucherCode: gift.code });
    expect(inbox.find((x: { number: string }) => x.number === withPoints.number)).toMatchObject({ pointsToRedeem: 500, pointsValueMinor: 50000, customerId });

    // A kiosk checks a voucher too, and the till sees it on the order; kiosks cannot order for later or use points.
    await app.get(EntitlementsService).changeTenantFeature(owner.id, tenantId, 'kiosk.basic', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });
    const kiosk = (await api().post(`/branches/${branchId}/ordering-devices`).set(as(owner, tenantId)).send({ kind: 'KIOSK', name: 'Front kiosk' }).expect(201)).body;
    const K = `Bearer ${kiosk.token}`;
    expect((await api().get('/ordering-device').set('Authorization', K).expect(200)).body.vouchers).toBe(true);
    const c2 = (await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send({ name: 'Gift 200', kind: 'STORED_VALUE', purpose: 'GIFT', funding: 'PREPAID', faceValueMinor: 20000, offlinePolicy: 'LIMITED', offlineLimitMinor: 20000, codePrefix: 'kio' }).expect(201)).body;
    await api().post(`/vouchers/campaigns/${c2.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
    const kv = (await api().post(`/vouchers/campaigns/${c2.id}/issue`).set(as(owner, tenantId)).send({}).expect(201)).body;
    expect((await api().post('/ordering-device/voucher-check').set('Authorization', K).send({ code: kv.code, lines: lines() }).expect(200)).body).toMatchObject({ ok: true, applyMinor: 20000 });
    await api().post('/ordering-device/orders').set('Authorization', K).send({ channel: 'TAKEAWAY', lines: lines(), usePoints: 100 }).expect(400);
    const ko = (await api().post('/ordering-device/orders').set('Authorization', K).send({ channel: 'TAKEAWAY', lines: lines(), voucherCode: kv.code }).expect(201)).body;
    // Sent again after being offline: taken once.
    const first = (await api().post('/ordering-device/orders').set('Authorization', K).send({ channel: 'TAKEAWAY', lines: lines(), clientRef: 'offline-ref-0001' }).expect(201)).body;
    const again = (await api().post('/ordering-device/orders').set('Authorization', K).send({ channel: 'TAKEAWAY', lines: lines(), clientRef: 'offline-ref-0001' }).expect(201)).body;
    expect(again).toMatchObject({ id: first.id, number: first.number, repeat: true });
    await api().post('/ordering-device/orders').set('Authorization', K).send({ channel: 'TAKEAWAY', lines: lines(), clientRef: 'bad ref' }).expect(400);
    const inbox3 = (await api().get('/terminals/me/incoming-orders').set('Authorization', till).expect(200)).body;
    expect(inbox3.find((x: { number: string }) => x.number === ko.number)).toMatchObject({ voucherCode: kv.code });
  });
});

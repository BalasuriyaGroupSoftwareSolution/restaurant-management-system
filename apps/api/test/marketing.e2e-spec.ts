/**
 * Phase 7 marketing: campaigns go only to customers who agreed, each email
 * carries an unsubscribe link that takes the agreement back, and SMS or
 * WhatsApp cannot be sent until a provider is connected. Real PostgreSQL;
 * email is captured by a fake EmailService.
 */
import { Global, Module, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import { MarketingModule } from '../src/marketing/marketing.module.js';
import { EmailService } from '../src/email/email.service.js';
import type { EmailMessage } from '../src/email/interfaces/email-message.interface.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { MarketingService } from '../src/marketing/marketing.service.js';
import { CustomerIntelligenceService } from '../src/customers/customer-intelligence.service.js';
import { CustomerEntity } from '../src/tenancy/entities/customer.entity.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, runE2e, setUpTenant } from './e2e-helpers.js';

const outbox: EmailMessage[] = [];
let failFor: string | null = null;
class FakeEmail {
  async send(m: EmailMessage) {
    if (m.recipients.includes(failFor ?? '')) throw new Error('Mailbox full');
    outbox.push(m);
  }
}
@Global()
@Module({ providers: [{ provide: EmailService, useClass: FakeEmail }], exports: [EmailService] })
class FakeEmailModule {}

runE2e('Marketing (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let rivalTenant: string;
  const api = () => request(app.getHttpServer());
  const grant = (t: string, by: UserEntity, key: string, status = 'ACTIVE') => app.get(EntitlementsService).changeTenantFeature(by.id, t, key, { status: status as 'ACTIVE', source: 'GRANT', note: 'e2e' });

  beforeAll(async () => {
    process.env.WEBSITE_URL = 'https://site.example/_Pages/Website/';
    app = await createTestApp([FakeEmailModule, TenancyModule, AuditModule, CustomersModule, MarketingModule]);
    owner = await makeUser(app, 'mk-owner@example.com');
    rival = await makeUser(app, 'mk-rival@example.com');
    tenantId = (await setUpTenant(app, owner, 'Spice Garden', 'SG1')).tenantId;
    rivalTenant = (await setUpTenant(app, rival, 'Rival Garden', 'RG1')).tenantId;
    const add = (name: string, phone: string, email: string | null, marketingConsent: boolean) => api().post('/customers').set(as(owner, tenantId)).send({ name, phone, email, marketingConsent }).expect(201);
    await add('Saman Perera', '0771000001', 'saman@example.com', true);
    await add('Kumari Silva', '0771000002', 'kumari@example.com', true);
    await add('Ruwan Jay', '0771000003', 'ruwan@example.com', false);
    await add('Nadee Fernando', '0771000004', null, true);
    await add('Bad Box', '0771000005', 'full@example.com', true);
  });

  afterAll(async () => {
    delete process.env.WEBSITE_URL;
    await app?.close();
  });

  it('needs a marketing module', async () => {
    await api().get('/campaigns').set(as(owner, tenantId)).expect(403);
    await grant(tenantId, owner, 'marketing.basic');
    await api().get('/campaigns').set(as(owner, tenantId)).expect(200).expect([]);
    await api().get('/campaigns/audience?channel=SMS').set(as(owner, tenantId)).expect(403);
  });

  it('counts and sends only to customers who agreed, with an unsubscribe link', async () => {
    const a = (await api().get('/campaigns/audience?channel=EMAIL').set(as(owner, tenantId)).expect(200)).body;
    expect(a).toMatchObject({ agreed: 4, reachable: 3, withoutAddress: 1 });

    await api().post('/campaigns').set(as(owner, tenantId)).send({ name: 'Weekend', channel: 'EMAIL', body: 'Hi' }).expect(400);
    const c = (await api().post('/campaigns').set(as(owner, tenantId)).send({ name: 'Weekend', channel: 'EMAIL', subject: 'Kottu night', body: 'Hello {name}, 2 for 1 on Friday.' }).expect(201)).body;
    expect(c).toMatchObject({ status: 'DRAFT' });
    await api().put(`/campaigns/${c.id}`).set(as(owner, tenantId)).send({ name: 'Weekend', channel: 'EMAIL', subject: 'Kottu night!', body: 'Hello {name}, 2 for 1 on Friday.' }).expect(200);

    failFor = 'full@example.com';
    // Sending queues the campaign; it goes out in the background.
    const queued = (await api().post(`/campaigns/${c.id}/send`).set(as(owner, tenantId)).expect(200)).body;
    expect(queued).toMatchObject({ status: 'SCHEDULED', recipientCount: 3 });
    await app.get(MarketingService).dispatchDue();
    expect((await api().get('/campaigns').set(as(owner, tenantId)).expect(200)).body[0]).toMatchObject({ id: c.id, status: 'SENT', recipientCount: 3, failedCount: 1 });
    // Running again writes to nobody twice.
    await app.get(MarketingService).dispatchDue();
    expect(outbox.map((m) => m.recipients[0]).sort()).toEqual(['kumari@example.com', 'saman@example.com']);
    const saman = outbox.find((m) => m.recipients[0] === 'saman@example.com')!;
    expect(saman.subject).toBe('Kottu night!');
    expect(saman.text).toContain('Hello Saman, 2 for 1 on Friday.');
    const link = /https:\/\/site\.example\/_Pages\/Website\/unsubscribe#t=([\w-]+)/.exec(saman.text ?? '');
    expect(link).not.toBeNull();
    expect(saman.html).toContain(link![0]);

    // Sent campaigns are fixed.
    await api().post(`/campaigns/${c.id}/send`).set(as(owner, tenantId)).expect(409);
    await api().put(`/campaigns/${c.id}`).set(as(owner, tenantId)).send({ name: 'x', channel: 'EMAIL', subject: 's', body: 'b' }).expect(409);

    // Opening the link does not unsubscribe; confirming does.
    const token = link![1]!;
    expect((await api().get(`/public/unsubscribe/${token}`).expect(200)).body).toEqual({ restaurant: 'Spice Garden', subscribed: true });
    await api().post(`/public/unsubscribe/${token}`).expect(200);
    expect((await api().get(`/public/unsubscribe/${token}`).expect(200)).body.subscribed).toBe(false);
    const row = await app.get(DataSource).getRepository(CustomerEntity).findOneByOrFail({ tenantId, email: 'saman@example.com' });
    expect(row).toMatchObject({ marketingConsent: false, consentChangedBy: 'unsubscribe link' });
    await api().get('/public/unsubscribe/not-a-real-token-at-all-xx').expect(404);

    const list = (await api().get('/campaigns').set(as(owner, tenantId)).expect(200)).body;
    expect(list[0]).toMatchObject({ id: c.id, recipientCount: 3, failedCount: 1, unsubscribed: 1 });
    expect((await api().get('/campaigns/audience?channel=EMAIL').set(as(owner, tenantId)).expect(200)).body.reachable).toBe(2);
  });

  it('SMS waits for a provider; other restaurants see nothing', async () => {
    await grant(tenantId, owner, 'marketing.sms');
    const sms = (await api().post('/campaigns').set(as(owner, tenantId)).send({ name: 'Text', channel: 'SMS', body: 'Hi {name}' }).expect(201)).body;
    const r = await api().post(`/campaigns/${sms.id}/send`).set(as(owner, tenantId)).expect(409);
    expect(r.body.message).toContain('No SMS provider is connected yet');
    await api().post(`/campaigns/${sms.id}/cancel`).set(as(owner, tenantId)).expect(200);

    await grant(rivalTenant, rival, 'marketing.basic');
    await api().get('/campaigns').set(as(rival, rivalTenant)).expect(200).expect([]);
    await api().post(`/campaigns/${sms.id}/send`).set(as(rival, rivalTenant)).expect(404);
  });

  it('scheduled campaigns wait for their time and can be cancelled until then', async () => {
    const before = outbox.length;
    const c = (await api().post('/campaigns').set(as(owner, tenantId)).send({ name: 'Later', channel: 'EMAIL', subject: 'Soon', body: 'Hi {name}' }).expect(201)).body;
    const at = new Date(Date.now() + 3 * 3600_000).toISOString();
    expect((await api().post(`/campaigns/${c.id}/send`).set(as(owner, tenantId)).send({ at }).expect(200)).body).toMatchObject({ status: 'SCHEDULED', scheduledAt: at });
    await app.get(MarketingService).dispatchDue();
    expect(outbox.length).toBe(before);
    await api().put(`/campaigns/${c.id}`).set(as(owner, tenantId)).send({ name: 'x', channel: 'EMAIL', subject: 's', body: 'b' }).expect(409);
    // At its time it goes; a second copy is not made.
    await app.get(MarketingService).dispatchDue(new Date(Date.now() + 4 * 3600_000));
    expect(outbox.length).toBe(before + 1); // Kumari only: Saman unsubscribed, Bad Box fails
    const d = (await api().post('/campaigns').set(as(owner, tenantId)).send({ name: 'Never', channel: 'EMAIL', subject: 'x', body: 'y' }).expect(201)).body;
    await api().post(`/campaigns/${d.id}/send`).set(as(owner, tenantId)).send({ at: new Date(Date.now() + 86_400_000).toISOString() }).expect(200);
    await api().post(`/campaigns/${d.id}/cancel`).set(as(owner, tenantId)).expect(200);
    await app.get(MarketingService).dispatchDue(new Date(Date.now() + 2 * 86_400_000));
    expect(outbox.length).toBe(before + 1);
    await api().post(`/campaigns/${c.id}/send`).set(as(owner, tenantId)).send({ at: new Date(Date.now() + 200 * 86_400_000).toISOString() }).expect(409);
  });

  it('birthday and win-back emails run once a day, once per person', async () => {
    await api().get('/campaigns/automations').set(as(owner, tenantId)).expect(200);
    const tz = 'Asia/Colombo';
    // 10:00 in Colombo today.
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const tenAm = new Date(`${local}T04:30:00.000Z`);
    const add = (name: string, phone: string, email: string, dateOfBirth?: string) => api().post('/customers').set(as(owner, tenantId)).send({ name, phone, email, marketingConsent: true, dateOfBirth }).expect(201);
    const bday = (await add('Birthday Girl', '0772000001', 'bday@example.com', `1990-${local.slice(5)}`)).body.id;
    await add('Not Today', '0772000002', 'other@example.com', '1990-01-01');
    const gone = (await add('Gone Quiet', '0772000003', 'quiet@example.com')).body.id;
    await app.get(CustomerIntelligenceService).refreshTenant(tenantId);
    await app.get(DataSource).query(`UPDATE customer_stats SET orders = 4, "totalSpendMinor" = 900000, "lastPurchaseAt" = now() - interval '70 days' WHERE "tenantId" = $1 AND "customerId" = $2`, [tenantId, gone]);

    await api().put('/campaigns/automations/BIRTHDAY').set(as(owner, tenantId)).send({ active: true, subject: 'Happy birthday', body: 'Happy birthday {name}!' }).expect(200);
    await api().put('/campaigns/automations/WIN_BACK').set(as(owner, tenantId)).send({ active: true, subject: 'We miss you', body: 'Come back {name}', inactiveDays: 5 }).expect(400);
    await api().put('/campaigns/automations/WIN_BACK').set(as(owner, tenantId)).send({ active: true, subject: 'We miss you', body: 'Come back {name}', inactiveDays: 60 }).expect(200);
    await api().put('/campaigns/automations/NOPE').set(as(owner, tenantId)).send({ active: true, subject: 's', body: 'b' }).expect(404);

    const before = outbox.length;
    // Before 09:00 nothing runs.
    await app.get(MarketingService).dispatchDue(new Date(`${local}T02:00:00.000Z`));
    expect(outbox.length).toBe(before);
    await app.get(MarketingService).dispatchDue(tenAm);
    const sentTo = outbox.slice(before).map((m) => m.recipients[0]).sort();
    expect(sentTo).toEqual(['bday@example.com', 'quiet@example.com']);
    expect(outbox.find((m) => m.recipients[0] === 'bday@example.com')!.text).toContain('Happy birthday Birthday!');
    // Later the same day: nothing again.
    await app.get(MarketingService).dispatchDue(new Date(tenAm.getTime() + 3600_000));
    expect(outbox.length).toBe(before + 2);
    const autos = (await api().get('/campaigns/automations').set(as(owner, tenantId)).expect(200)).body;
    expect(autos.map((a: { kind: string; sent: number; lastRunOn: string }) => [a.kind, a.sent, a.lastRunOn])).toEqual([
      ['BIRTHDAY', 1, local],
      ['WIN_BACK', 1, local],
    ]);
    const list = (await api().get('/campaigns').set(as(owner, tenantId)).expect(200)).body;
    expect(list.filter((c: { automatic: boolean }) => c.automatic).map((c: { name: string; status: string }) => [c.name, c.status]).sort()).toEqual([
      [`Birthdays ${local}`, 'SENT'],
      [`Win-back ${local}`, 'SENT'],
    ]);
    expect(bday).toBeTruthy();
    // Another restaurant sees only its own, switched off.
    expect((await api().get('/campaigns/automations').set(as(rival, rivalTenant)).expect(200)).body.map((x: { active: boolean; sent: number }) => [x.active, x.sent])).toEqual([[false, 0], [false, 0]]);
  });
});

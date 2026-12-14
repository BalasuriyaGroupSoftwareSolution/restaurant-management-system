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
    const sent = (await api().post(`/campaigns/${c.id}/send`).set(as(owner, tenantId)).expect(200)).body;
    expect(sent).toMatchObject({ status: 'SENT', recipientCount: 3, sent: 2, failed: 1 });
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
});

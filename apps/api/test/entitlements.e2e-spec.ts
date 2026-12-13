/**
 * Voucher work, stage 2: feature entitlements, add-on requests and approval,
 * limits and usage, against a real PostgreSQL. Run like the other e2e tests
 * (it DROPS the schema of DB_NAME: use a scratch database).
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { PlatformRole } from '@dineflow/shared-types';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { PlatformModule } from '../src/platform/platform.module.js';
import { EntitlementsModule } from '../src/entitlements/entitlements.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { PlatformAdminEntity } from '../src/platform/entities/platform-admin.entity.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, runE2e, setUpTenant, type TestTenant } from './e2e-helpers.js';

runE2e('Vouchers stage 2: feature entitlements (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let other: UserEntity;
  let boss: UserEntity;
  let support: UserEntity;
  let t: TestTenant;
  let t2: TestTenant;
  let svc: EntitlementsService;
  const server = () => app.getHttpServer();
  const enabled = async (u: UserEntity, tenantId: string) => (await request(server()).get('/billing/entitlements').set(as(u, tenantId)).expect(200)).body.features as string[];

  beforeAll(async () => {
    delete process.env.PLATFORM_SIGNUP_MODE;
    process.env.AWS_BUCKET_NAME ??= 'e2e-test-bucket';
    process.env.AWS_ENDPOINT ??= 'http://127.0.0.1:7030';
    process.env.AWS_FORCE_PATH_STYLE ??= 'true';
    process.env.AWS_REGION ??= 'us-east-1';
    process.env.AWS_ACCESS_KEY ??= 'e2e-access-key';
    process.env.AWS_SECRET_KEY ??= 'e2e-secret-key-16ch';
    app = await createTestApp([TenancyModule, PlatformModule, EntitlementsModule]);
    svc = app.get(EntitlementsService);
    owner = await makeUser(app, 'ent-owner@example.com');
    other = await makeUser(app, 'ent-other@example.com');
    boss = await makeUser(app, 'ent-boss@example.com');
    support = await makeUser(app, 'ent-support@example.com');
    const admins = app.get(DataSource).getRepository(PlatformAdminEntity);
    await admins.save(admins.create({ userId: boss.id, role: PlatformRole.SUPER, active: true, createdBy: null }));
    await admins.save(admins.create({ userId: support.id, role: PlatformRole.SUPPORT, active: true, createdBy: null }));
    t = await setUpTenant(app, owner, 'Voucher Cafe', 'VC1');
    t2 = await setUpTenant(app, other, 'Other Cafe', 'OC1');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('a new restaurant on the Business trial has the Professional voucher features, not the Enterprise ones', async () => {
    const f = await enabled(owner, t.tenantId);
    expect(f).toEqual(expect.arrayContaining(['voucher.basic', 'voucher.discount', 'voucher.gift_card', 'voucher.export']));
    expect(f).not.toContain('voucher.bulk_generation');
    expect(f).not.toContain('voucher.corporate');
    expect((await svc.check(t.tenantId, 'voucher.basic')).limits).toEqual({ maxActiveCampaigns: 10 });
  });

  it('Starter has no vouchers; Chain has all of them with the bulk limits', async () => {
    await request(server()).post(`/platform/tenants/${t2.tenantId}/plan`).set(as(boss)).send({ planCode: 'STARTER', billingPeriod: 'MONTHLY', reason: 'test' }).expect(200);
    svc.forget();
    expect((await enabled(other, t2.tenantId)).filter((k) => k.startsWith('voucher.'))).toEqual([]);
    await request(server()).post(`/platform/tenants/${t2.tenantId}/plan`).set(as(boss)).send({ planCode: 'CHAIN', billingPeriod: 'MONTHLY', reason: 'test' }).expect(200);
    svc.forget();
    expect((await enabled(other, t2.tenantId)).filter((k) => k.startsWith('voucher.'))).toHaveLength(9);
    expect((await svc.check(t2.tenantId, 'voucher.bulk_generation')).limits).toEqual({ maxBatchSize: 5000, monthlyVouchers: 20000 });
  });

  it('a refused feature gives a 403 the owner can act on', async () => {
    await expect(svc.assert(t.tenantId, 'voucher.bulk_generation')).rejects.toMatchObject({ response: { code: 'FEATURE_NOT_ENABLED', message: expect.stringMatching(/Billing > Add-ons/) } });
  });

  it('owner asks for an add-on; a request is not an activation; platform approves it as a 14-day trial', async () => {
    const offers = (await request(server()).get('/billing/features').set(as(owner, t.tenantId)).expect(200)).body as { key: string; entitlement: { allowed: boolean } }[];
    expect(offers.find((o) => o.key === 'voucher.bulk_generation')).toMatchObject({ entitlement: { allowed: false } });

    const r = await request(server()).post('/billing/feature-requests').set(as(owner, t.tenantId)).send({ featureKey: 'voucher.bulk_generation', note: 'New Year campaign' }).expect(201);
    await request(server()).post('/billing/feature-requests').set(as(owner, t.tenantId)).send({ featureKey: 'voucher.bulk_generation' }).expect(409);
    expect(await enabled(owner, t.tenantId)).not.toContain('voucher.bulk_generation');

    const queue = (await request(server()).get('/platform/feature-requests?status=PENDING').set(as(support)).expect(200)).body;
    expect(queue).toEqual([expect.objectContaining({ id: r.body.id, tenantName: 'Voucher Cafe', featureKey: 'voucher.bulk_generation', note: 'New Year campaign' })]);
    await request(server()).post(`/platform/feature-requests/${r.body.id}/decide`).set(as(support)).send({ approve: true }).expect(403);
    await request(server())
      .post(`/platform/feature-requests/${r.body.id}/decide`)
      .set(as(boss))
      .send({ approve: true, trialDays: 14, limits: { maxBatchSize: 1000, monthlyVouchers: 2000 }, note: 'Trial first' })
      .expect(201);

    const e = await svc.check(t.tenantId, 'voucher.bulk_generation');
    expect(e).toMatchObject({ allowed: true, source: 'TRIAL', limits: { maxBatchSize: 1000, monthlyVouchers: 2000 } });
    expect(await enabled(owner, t.tenantId)).toContain('voucher.bulk_generation');
  });

  it('limits and monthly usage', async () => {
    await expect(svc.assertLimit(t.tenantId, 'voucher.bulk_generation', 'maxBatchSize', 1001, { label: 'vouchers in one batch' })).rejects.toMatchObject({ response: { code: 'FEATURE_LIMIT', max: 1000 } });
    await svc.assertLimit(t.tenantId, 'voucher.bulk_generation', 'maxBatchSize', 1000, { label: 'vouchers in one batch' });
    await app.get(DataSource).transaction((m) => svc.addUsage(m, t.tenantId, 'voucher.bulk_generation', 'vouchers', 1500));
    await app.get(DataSource).transaction((m) => svc.addUsage(m, t.tenantId, 'voucher.bulk_generation', 'vouchers', 400));
    expect(await svc.usage(t.tenantId, 'voucher.bulk_generation', 'vouchers')).toBe(1900);
    await expect(svc.assertLimit(t.tenantId, 'voucher.bulk_generation', 'monthlyVouchers', 101, { monthlyMetric: 'vouchers', label: 'vouchers' })).rejects.toMatchObject({ response: { code: 'FEATURE_LIMIT', current: 1900 } });
    const usage = (await request(server()).get('/platform/feature-usage').set(as(support)).expect(200)).body;
    expect(usage.usage).toEqual([expect.objectContaining({ tenantName: 'Voucher Cafe', featureKey: 'voucher.bulk_generation', metric: 'vouchers', amount: 1900 })]);
  });

  it('suspending an add-on switches it off, also when the plan includes the feature; history is kept', async () => {
    await request(server()).put(`/platform/tenants/${t.tenantId}/features/voucher.gift_card`).set(as(boss)).send({ status: 'ACTIVE', source: 'GRANT' }).expect(200);
    await request(server()).put(`/platform/tenants/${t.tenantId}/features/voucher.gift_card`).set(as(boss)).send({ status: 'SUSPENDED', note: 'Unpaid add-on' }).expect(200);
    expect(await enabled(owner, t.tenantId)).not.toContain('voucher.gift_card');
    await request(server()).put(`/platform/tenants/${t.tenantId}/features/voucher.gift_card`).set(as(boss)).send({ status: 'APPROVED' }).expect(409);
    await request(server()).put(`/platform/tenants/${t.tenantId}/features/voucher.gift_card`).set(as(boss)).send({ status: 'ACTIVE' }).expect(200);
    expect(await enabled(owner, t.tenantId)).toContain('voucher.gift_card');
    const hist = (await request(server()).get(`/platform/tenants/${t.tenantId}/features`).set(as(support)).expect(200)).body.history as { action: string }[];
    expect(hist.map((h) => h.action)).toEqual(expect.arrayContaining(['addon.requested', 'addon.active', 'addon.suspended']));
  });

  it('a trial past its end expires in the daily check', async () => {
    await app.get(DataSource).query(`UPDATE tenant_feature SET "endsAt" = now() - interval '1 minute' WHERE "tenantId" = $1 AND "featureKey" = 'voucher.bulk_generation'`, [t.tenantId]);
    svc.forget();
    expect(await enabled(owner, t.tenantId)).not.toContain('voucher.bulk_generation');
    expect((await request(server()).post('/platform/feature-expiry-check').set(as(boss)).expect(201)).body.expired).toBe(1);
    const row = await app.get(DataSource).query(`SELECT status FROM tenant_feature WHERE "tenantId" = $1 AND "featureKey" = 'voucher.bulk_generation'`, [t.tenantId]);
    expect(row[0].status).toBe('EXPIRED');
  });

  it('suspended subscription: paid features are off', async () => {
    await request(server()).post(`/platform/tenants/${t2.tenantId}/suspend`).set(as(boss)).send({ reason: 'test' }).expect(200);
    svc.forget();
    expect(await svc.has(t2.tenantId, 'voucher.basic')).toBe(false);
    expect((await svc.check(t2.tenantId, 'voucher.basic')).reason).toBe('SUBSCRIPTION_INACTIVE');
    await request(server()).post(`/platform/tenants/${t2.tenantId}/reactivate`).set(as(boss)).send({ reason: 'test' }).expect(200);
    svc.forget();
    expect(await svc.has(t2.tenantId, 'voucher.basic')).toBe(true);
  });

  it('plan contents are changed centrally, with no package names in code', async () => {
    const plans = (await request(server()).get('/platform/plans').set(as(boss)).expect(200)).body as { id: string; code: string }[];
    const business = plans.find((p) => p.code === 'BUSINESS')!;
    const before = (await request(server()).get(`/platform/plans/${business.id}/features`).set(as(support)).expect(200)).body.features as { key: string }[];
    await request(server())
      .put(`/platform/plans/${business.id}/features`)
      .set(as(boss))
      .send({ features: [...before, { key: 'voucher.corporate', limits: { maxCorporateAccounts: 3 } }] })
      .expect(200);
    expect(await enabled(owner, t.tenantId)).toContain('voucher.corporate');
    await request(server()).put(`/platform/plans/${business.id}/features`).set(as(boss)).send({ features: [{ key: 'voucher.nope' }] }).expect(400);
    await request(server()).put(`/platform/plans/${business.id}/features`).set(as(boss)).send({ features: before }).expect(200);
  });

  it('only owners and admins ask for add-ons; one restaurant never sees another’s requests', async () => {
    await request(server()).get('/billing/features').set(as(other, t.tenantId)).expect(403);
    const mine = (await request(server()).get('/billing/feature-requests').set(as(other, t2.tenantId)).expect(200)).body;
    expect(mine).toEqual([]);
    const theirs = (await request(server()).get('/billing/feature-requests').set(as(owner, t.tenantId)).expect(200)).body as { id: string }[];
    await request(server()).post(`/billing/feature-requests/${theirs[0]!.id}/cancel`).set(as(other, t2.tenantId)).expect(404);
  });
});

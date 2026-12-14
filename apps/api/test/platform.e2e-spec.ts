/**
 * Stage 13: platform admin, plans, limits, suspend/reactivate, payments and the
 * daily status check, against a real PostgreSQL. Run like the other e2e tests:
 *   $env:E2E_DATABASE="true"; pnpm --filter @dineflow/api test:e2e   (PowerShell)
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, PlatformRole, type PosOrder, type SyncPushEvent, type SyncPushResponse } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { PlatformModule } from '../src/platform/platform.module.js';
import { PlatformAdminEntity } from '../src/platform/entities/platform-admin.entity.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { addBranch, as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant, type TestTenant } from './e2e-helpers.js';

let keySeq = 0;
const key = () => `p13-${process.pid}-${++keySeq}-${Math.random().toString(36).slice(2, 8)}`;

/** A paid takeaway order as a till would upload it, with totals from the Sri Lanka pack. */
function sale(n: number): PosOrder {
  const id = `01938a6e-1300-7000-8000-${String(n).padStart(12, '0')}`;
  const base: PosOrder = {
    id,
    receiptNo: `T1-${String(n).padStart(6, '0')}`,
    status: 'OPEN',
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
    businessDate: '2026-12-10',
    openedBy: 'staff0000001',
    openedAt: '2026-12-10T05:00:00.000Z',
    updatedAt: '2026-12-10T05:00:00.000Z',
    version: 1,
    voidReason: null,
    payments: [],
    paidAt: null,
    shiftId: null,
    kitchenTickets: [],
    lines: [
      {
        id: `${id.slice(0, -3)}L01`,
        position: 1,
        productId: 'prod00000001',
        variantId: null,
        name: 'Kottu',
        variantName: null,
        modifiers: [],
        quantity: 1,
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
  return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor };
}
const event = (o: PosOrder): SyncPushEvent => ({ idempotencyKey: key(), type: 'order.created', aggregateId: o.id, payload: o, createdAt: o.updatedAt });

runE2e('Stage 13: platform admin and subscriptions (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let support: UserEntity;
  let boss: UserEntity;
  let t: TestTenant;
  let till1: string;
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    delete process.env.PLATFORM_SIGNUP_MODE;
    process.env.AWS_BUCKET_NAME ??= 'e2e-test-bucket';
    process.env.AWS_ENDPOINT ??= 'http://127.0.0.1:7030';
    process.env.AWS_FORCE_PATH_STYLE ??= 'true';
    process.env.AWS_REGION ??= 'us-east-1';
    process.env.AWS_ACCESS_KEY ??= 'e2e-access-key';
    process.env.AWS_SECRET_KEY ??= 'e2e-secret-key-16ch';
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, PlatformModule]);
    owner = await makeUser(app, 'p13-owner@example.com');
    support = await makeUser(app, 'p13-support@example.com');
    boss = await makeUser(app, 'p13-boss@example.com');
    const admins = app.get(DataSource).getRepository(PlatformAdminEntity);
    await admins.save(admins.create({ userId: boss.id, role: PlatformRole.SUPER, active: true, createdBy: null }));
    await admins.save(admins.create({ userId: support.id, role: PlatformRole.SUPPORT, active: true, createdBy: null }));
    t = await setUpTenant(app, owner, 'Kottu Corner', 'KC1');
    till1 = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T1');
  });

  afterAll(async () => {
    delete process.env.PLATFORM_SIGNUP_MODE;
    await app?.close();
  });

  const billing = async () => (await request(server()).get('/billing').set(as(owner, t.tenantId)).expect(200)).body;
  const log = async () =>
    ((await request(server()).get(`/platform/tenants/${t.tenantId}`).set(as(boss)).expect(200)).body.events as { type: string; toStatus: string | null; actorEmail: string | null; reason: string }[]).reverse();
  const push = (events: SyncPushEvent[]) => request(server()).post('/sync/push').set('Authorization', till1).send({ events });

  it('starts a self-signed-up restaurant on a 14-day Business trial, and logs it', async () => {
    const b = await billing();
    expect(b).toMatchObject({ status: 'TRIAL', plan: { code: 'BUSINESS', maxBranches: 3, maxTerminals: 10 }, usage: { branches: 1, terminals: 1 } });
    const days = (new Date(b.trialEndsAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThan(14.1);
    expect(await log()).toEqual([expect.objectContaining({ type: 'STARTED', toStatus: 'TRIAL', actorEmail: 'p13-owner@example.com' })]);
  });

  it('lets only platform admins into /platform, and only SUPER admins change things', async () => {
    await request(server()).get('/platform/tenants').set(as(owner)).expect(403);
    const list = await request(server()).get('/platform/tenants').set(as(support)).expect(200);
    expect(list.body).toEqual([expect.objectContaining({ name: 'Kottu Corner', status: 'TRIAL', planCode: 'BUSINESS', branches: 1, tills: 1, ownerEmail: 'p13-owner@example.com' })]);
    await request(server()).post(`/platform/tenants/${t.tenantId}/suspend`).set(as(support)).send({ reason: 'test' }).expect(403);
    expect((await request(server()).get('/platform/me').set(as(support)).expect(200)).body).toMatchObject({ role: 'SUPPORT', settings: { signupMode: 'trial', graceDays: 7 } });
  });

  it('enforces plan limits on new branches and tills, but never stops ones already running', async () => {
    await request(server()).post(`/platform/tenants/${t.tenantId}/plan`).set(as(boss)).send({ planCode: 'STARTER', billingPeriod: 'MONTHLY', reason: 'Customer chose Starter' }).expect(200);
    // Starter: 1 branch, 2 tills. The first till is paired and keeps working.
    await pairTerminal(app, owner, t.tenantId, t.branchId, 'T2');
    const third = await request(server()).post('/terminals').set(as(owner, t.tenantId)).send({ branchId: t.branchId, name: 'Till 3', code: 'T3' }).expect(403);
    expect(third.body.message).toMatch(/Starter plan allows 2 tills/);
    await request(server()).post('/branches').set(as(owner, t.tenantId)).send({ name: 'Kandy', code: 'KC2', address: '2 Hill St, Kandy', taxProfileId: t.profileId }).expect(403);
    expect((await push([event(sale(1))]).expect(200)).body.results[0].status).toBe('APPLIED');

    // Back to Business: the branch can be added again.
    await request(server()).post(`/platform/tenants/${t.tenantId}/plan`).set(as(boss)).send({ planCode: 'BUSINESS', billingPeriod: 'MONTHLY', reason: 'Upgraded' }).expect(200);
    await addBranch(app, owner, t, 'KC2');
    const types = (await log()).map((e) => e.type);
    expect(types.filter((x) => x === 'PLAN_CHANGED')).toHaveLength(2);
  });

  it('suspends: website blocked except Billing, tills cannot upload or pair; reactivating uploads the saved sales once', async () => {
    // A spare till got its pairing code before the suspension.
    const spareTill = await request(server()).post('/terminals').set(as(owner, t.tenantId)).send({ branchId: t.branchId, name: 'Spare', code: 'T9' }).expect(201);
    const code = (await request(server()).post(`/terminals/${spareTill.body.id}/pairing-code`).set(as(owner, t.tenantId)).expect(201)).body.pairingCode;

    await request(server()).post(`/platform/tenants/${t.tenantId}/suspend`).set(as(boss)).send({ reason: 'Asked to pause' }).expect(200);

    const blocked = await request(server()).get('/branches').set(as(owner, t.tenantId)).expect(403);
    expect(blocked.body.message).toMatch(/suspended/);
    expect((await billing()).status).toBe('SUSPENDED');
    await request(server()).get('/billing/status').set(as(owner, t.tenantId)).expect(200);

    // The till keeps selling offline. It can still check in (so it is NOT told it was
    // disabled, which would stop it selling), but its uploads are refused until reactivation.
    await request(server()).get('/terminals/me').set('Authorization', till1).expect(200);
    const saved = [event(sale(2)), event(sale(3))];
    expect((await push(saved).expect(403)).body.message).toMatch(/Sales stay saved on this till/);
    // No new till can be paired while suspended.
    await request(server()).post('/terminals/pair').send({ pairingCode: code }).expect(403);

    await request(server()).post(`/platform/tenants/${t.tenantId}/reactivate`).set(as(boss)).send({ reason: 'Paid by phone' }).expect(200);
    expect((await billing()).status).toBe('TRIAL'); // trial dates still run
    expect((await push(saved).expect(200)).body.results.map((r: { status: string }) => r.status)).toEqual(['APPLIED', 'APPLIED']);
    // The till did not hear the answer and sends them again: no duplicates.
    expect(((await push(saved).expect(200)).body as SyncPushResponse).results.map((r) => r.status)).toEqual(['DUPLICATE', 'DUPLICATE']);
    const orders = await app.get(DataSource).query(`SELECT count(*)::int AS n FROM sales_order WHERE "tenantId" = $1`, [t.tenantId]);
    expect(orders[0].n).toBe(3);

    const changes = (await log()).filter((e) => e.type === 'STATUS_CHANGED');
    expect(changes.map((e) => [e.toStatus, e.reason, e.actorEmail])).toEqual([
      ['SUSPENDED', 'Asked to pause', 'p13-boss@example.com'],
      ['TRIAL', 'Paid by phone', 'p13-boss@example.com'],
    ]);
  });

  it('records a bank payment: the paid month starts when the trial ends', async () => {
    const before = await billing();
    const r = await request(server())
      .post(`/platform/tenants/${t.tenantId}/payments`)
      .set(as(boss))
      .send({ amountMinor: 1290000, paidOn: '2026-12-10', method: 'BANK_TRANSFER', periods: 1, reference: 'BOC-778812', vendorInvoiceNo: 'BG-INV-0001' })
      .expect(201);
    expect(r.body.payment.periodStart).toBe(before.trialEndsAt);
    const after = await billing();
    expect(after).toMatchObject({ status: 'ACTIVE', payments: [expect.objectContaining({ amountMinor: 1290000, reference: 'BOC-778812', vendorInvoiceNo: 'BG-INV-0001', currencyCode: 'LKR' })] });
    expect(after.currentPeriodEnd).toBe(after.payments[0].periodEnd);
  });

  it('daily check: unpaid -> PAST_DUE (still works) -> SUSPENDED after 7 days grace, logged as the system', async () => {
    const { currentPeriodEnd } = await billing();
    const day = (n: number) => new Date(new Date(currentPeriodEnd).getTime() + n * 86_400_000).toISOString();

    const r1 = await request(server()).post('/platform/daily-check').set(as(boss)).send({ now: day(1) }).expect(200);
    expect(r1.body.changes).toEqual([{ tenantId: t.tenantId, from: 'ACTIVE', to: 'PAST_DUE' }]);
    await request(server()).get('/branches').set(as(owner, t.tenantId)).expect(200);
    await request(server()).post('/sync/push').set('Authorization', till1).send({ events: [event(sale(4))] }).expect(200);

    // Running twice the same day changes nothing.
    expect((await request(server()).post('/platform/daily-check').set(as(boss)).send({ now: day(1) }).expect(200)).body.changes).toEqual([]);

    const r2 = await request(server()).post('/platform/daily-check').set(as(boss)).send({ now: day(8) }).expect(200);
    expect(r2.body.changes).toEqual([{ tenantId: t.tenantId, from: 'PAST_DUE', to: 'SUSPENDED' }]);
    await request(server()).get('/branches').set(as(owner, t.tenantId)).expect(403);

    const system = (await log()).filter((e) => e.type === 'STATUS_CHANGED' && e.actorEmail === null);
    expect(system.map((e) => e.toStatus)).toEqual(['PAST_DUE', 'SUSPENDED']);

    // Paying again brings it straight back.
    await request(server())
      .post(`/platform/tenants/${t.tenantId}/payments`)
      .set(as(boss))
      .send({ amountMinor: 2580000, paidOn: '2026-12-10', method: 'CHEQUE', periods: 2 })
      .expect(201);
    expect((await billing()).status).toBe('ACTIVE');
  });

  it('invite-only mode: owners cannot create restaurants; Balasuriya Group can, for an existing account', async () => {
    process.env.PLATFORM_SIGNUP_MODE = 'invite';
    try {
      const newOwner = await makeUser(app, 'p13-new@example.com');
      const refused = await request(server()).post('/tenants').set(as(newOwner)).send({ name: 'Hoppers Hut', countryCode: 'LK', currencyCode: 'LKR', timeZone: 'Asia/Colombo' }).expect(403);
      expect(refused.body.message).toMatch(/set up by Balasuriya Group/);

      const body = { name: 'Hoppers Hut', countryCode: 'LK', currencyCode: 'LKR', timeZone: 'Asia/Colombo', planCode: 'STARTER', trialDays: 30 };
      await request(server()).post('/platform/tenants').set(as(boss)).send({ ...body, ownerEmail: 'nobody@example.com' }).expect(400);
      await request(server()).post('/platform/tenants').set(as(support)).send({ ...body, ownerEmail: 'p13-new@example.com' }).expect(403);
      const made = await request(server()).post('/platform/tenants').set(as(boss)).send({ ...body, ownerEmail: 'P13-NEW@example.com' }).expect(201);
      expect(made.body.subscription).toMatchObject({ status: 'TRIAL' });

      const mine = await request(server()).get('/tenants/mine').set(as(newOwner)).expect(200);
      expect(mine.body).toEqual([expect.objectContaining({ role: 'OWNER', tenant: expect.objectContaining({ name: 'Hoppers Hut' }) })]);
    } finally {
      delete process.env.PLATFORM_SIGNUP_MODE;
    }
  });

  it('manages plans and platform admins (SUPER only), and a SUPER admin cannot lock themselves out', async () => {
    const plans = (await request(server()).get('/platform/plans').set(as(support)).expect(200)).body as { id: string; code: string }[];
    expect(plans.map((p) => p.code)).toEqual(['STARTER', 'BUSINESS', 'CHAIN']);
    const starter = plans[0]!;
    const patch = { name: 'Starter', monthlyPriceMinor: 550000, yearlyPriceMinor: 5500000, maxBranches: 1, maxTerminals: 3, features: ['1 branch, 3 tills'], active: true, sortOrder: 10 };
    await request(server()).patch(`/platform/plans/${starter.id}`).set(as(support)).send(patch).expect(403);
    expect((await request(server()).patch(`/platform/plans/${starter.id}`).set(as(boss)).send(patch).expect(200)).body).toMatchObject({ code: 'STARTER', maxTerminals: 3 });

    const admins = (await request(server()).get('/platform/admins').set(as(boss)).expect(200)).body as { id: string; email: string }[];
    const me = admins.find((a) => a.email === 'p13-boss@example.com')!;
    await request(server()).patch(`/platform/admins/${me.id}`).set(as(boss)).send({ active: false }).expect(400);
    await request(server()).post('/platform/admins').set(as(boss)).send({ email: 'p13-owner@example.com', role: 'SUPPORT' }).expect(201);
    await request(server()).get('/platform/tenants').set(as(owner)).expect(200);
  });

  it('issues and settles subscription invoices, publishes POS updates, tracks till appVersion, and exposes backups config', async () => {
    // 1) Subscription invoices: issue, void, and settle via payment
    const inv1 = await request(server())
      .post(`/platform/tenants/${t.tenantId}/invoices`)
      .set(as(boss))
      .send({ periods: 1, dueDate: '2026-12-20', vendorInvoiceNo: 'BG-ACC-101', note: 'January renewal' })
      .expect(201);
    expect(inv1.body).toMatchObject({ status: 'OPEN', vendorInvoiceNo: 'BG-ACC-101' });

    const inv2 = await request(server())
      .post(`/platform/tenants/${t.tenantId}/invoices`)
      .set(as(boss))
      .send({ periods: 1, dueDate: '2026-12-25' })
      .expect(201);
    await request(server())
      .post(`/platform/tenants/${t.tenantId}/invoices/${inv2.body.id}/void`)
      .set(as(boss))
      .send({ reason: 'Issued in error' })
      .expect(200);

    await request(server())
      .post(`/platform/tenants/${t.tenantId}/payments`)
      .set(as(boss))
      .send({ amountMinor: inv1.body.amountMinor, paidOn: '2026-12-10', method: 'BANK_TRANSFER', periods: 1, invoiceId: inv1.body.id })
      .expect(201);

    const b = await billing();
    const settled = b.invoices.find((i: { id: string }) => i.id === inv1.body.id);
    const voided = b.invoices.find((i: { id: string }) => i.id === inv2.body.id);
    expect(settled.status).toBe('PAID');
    expect(voided.status).toBe('VOID');

    // 2) POS auto-update feed & till appVersion tracking
    await request(server())
      .post('/platform/pos-releases')
      .set(as(boss))
      .send({
        version: '0.2.0',
        fileName: 'DineFlow-POS-Setup-0.2.0.exe',
        downloadUrl: 'https://github.com/balasuriyagroup/dineflow/releases/download/pos-v0.2.0/DineFlow-POS-Setup-0.2.0.exe',
        sha512: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
        sizeBytes: 42000000,
        releaseNotes: 'Auto-update support',
        mandatory: false,
      })
      .expect(201);

    const latest = await request(server()).get('/pos-updates/latest').expect(200);
    expect(latest.body).toMatchObject({ version: '0.2.0', fileName: 'DineFlow-POS-Setup-0.2.0.exe' });
    const yml = await request(server()).get('/pos-updates/latest.yml').expect(200);
    expect(yml.text).toContain('version: "0.2.0"');

    await request(server()).get('/terminals/me').set('Authorization', till1).set('x-dineflow-pos-version', '0.1.0').expect(200);
    const fleet = await request(server()).get('/platform/pos-releases').set(as(support)).expect(200);
    expect(fleet.body.latestVersion).toBe('0.2.0');
    expect(fleet.body.tills).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'T1', appVersion: '0.1.0' })]));

    // Staged rollout: v0.3.0 at 0% is offered to no till; at 100% to every till. SUPPORT may not change it.
    const staged = await request(server())
      .post('/platform/pos-releases')
      .set(as(boss))
      .send({
        version: '0.3.0',
        fileName: 'DineFlow-POS-Setup-0.3.0.exe',
        downloadUrl: 'https://github.com/balasuriyagroup/dineflow/releases/download/pos-v0.3.0/DineFlow-POS-Setup-0.3.0.exe',
        sha512: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB==',
        rolloutPercent: 0,
      })
      .expect(201);
    expect(staged.body.rolloutPercent).toBe(0);
    const tillId = fleet.body.tills.find((t: { code: string }) => t.code === 'T1').id as string;
    expect((await request(server()).get(`/pos-updates/latest?terminal=${tillId}`).expect(200)).body.version).toBe('0.2.0');
    await request(server()).patch(`/platform/pos-releases/${staged.body.id}`).set(as(support)).send({ rolloutPercent: 100 }).expect(403);
    await request(server()).patch(`/platform/pos-releases/${staged.body.id}`).set(as(boss)).send({ rolloutPercent: 101 }).expect(400);
    await request(server()).patch(`/platform/pos-releases/${staged.body.id}`).set(as(boss)).send({ rolloutPercent: 100 }).expect(200);
    expect((await request(server()).get(`/pos-updates/latest?terminal=${tillId}`).expect(200)).body.version).toBe('0.3.0');
    const fleet2 = await request(server()).get('/platform/pos-releases').set(as(support)).expect(200);
    expect(fleet2.body).toMatchObject({ latestVersion: '0.3.0', latestRolloutPercent: 100 });
    expect(fleet2.body.tills).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'T1', offeredLatest: true })]));

    // 3) Backups settings & history endpoint (SUPPORT reads, SUPER runs)
    const backups = await request(server()).get('/platform/backups').set(as(support)).expect(200);
    expect(backups.body.settings).toMatchObject({ retentionDays: 30, schedule: '0 1 * * *', timeZone: 'Asia/Colombo' });
    await request(server()).post('/platform/backups/run').set(as(support)).expect(403);
  });
});

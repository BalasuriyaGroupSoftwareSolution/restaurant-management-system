/**
 * Vouchers and corporate benefits, stage 12: who may do what, and what one
 * restaurant can never see of another.
 *
 * The role matrix is read from DEFAULT_ROLE_PERMISSIONS, so a change to a
 * role's defaults changes what this test expects. A call the role may make
 * must get past the permission check (any answer except 403); one it may not
 * make must get 403. Bodies are left empty and ids made up, so nothing is
 * changed by an allowed call: it stops at validation (400) or "not found".
 * Real PostgreSQL (it DROPS the schema of DB_NAME).
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { DEFAULT_ROLE_PERMISSIONS, Permission, type StaffRole } from '@dineflow/shared-types';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { CustomersModule } from '../src/customers/customers.module.js';
import { PromotionsModule } from '../src/promotions/promotions.module.js';
import { LoyaltyModule } from '../src/loyalty/loyalty.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { PlatformModule } from '../src/platform/platform.module.js';
import { EntitlementsModule } from '../src/entitlements/entitlements.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import { VouchersModule } from '../src/vouchers/vouchers.module.js';
import { CorporateModule } from '../src/corporate/corporate.module.js';
import { VoucherReportsModule } from '../src/voucher-reports/voucher-reports.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { addBranch, as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant, type TestTenant } from './e2e-helpers.js';

const NO_SUCH = 'zzzzzzzzzzzz';
type Call = { method: 'get' | 'post' | 'put'; path: string; permission: Permission; or?: Permission };

/** Every Cloud route of the module, with the permission it needs. */
const CALLS: Call[] = [
  { method: 'get', path: '/vouchers/campaigns', permission: Permission.VOUCHER_VIEW },
  { method: 'get', path: `/vouchers/campaigns/${NO_SUCH}`, permission: Permission.VOUCHER_VIEW },
  { method: 'post', path: '/vouchers/campaigns', permission: Permission.VOUCHER_MANAGE },
  { method: 'put', path: `/vouchers/campaigns/${NO_SUCH}`, permission: Permission.VOUCHER_MANAGE },
  { method: 'post', path: `/vouchers/campaigns/${NO_SUCH}/status`, permission: Permission.VOUCHER_MANAGE },
  { method: 'post', path: `/vouchers/campaigns/${NO_SUCH}/issue`, permission: Permission.VOUCHER_MANAGE },
  { method: 'post', path: `/vouchers/campaigns/${NO_SUCH}/generate`, permission: Permission.VOUCHER_BULK_GENERATE },
  { method: 'get', path: `/vouchers/export.csv?campaignId=${NO_SUCH}`, permission: Permission.VOUCHER_EXPORT },
  { method: 'post', path: '/vouchers/print', permission: Permission.VOUCHER_EXPORT },
  { method: 'get', path: '/vouchers/redemptions', permission: Permission.VOUCHER_VIEW },
  { method: 'post', path: `/vouchers/redemptions/${NO_SUCH}/resolve`, permission: Permission.VOUCHER_OVERRIDE },
  { method: 'post', path: '/vouchers/bulk-cancel', permission: Permission.VOUCHER_CANCEL },
  { method: 'get', path: '/vouchers', permission: Permission.VOUCHER_VIEW },
  { method: 'post', path: `/vouchers/${NO_SUCH}/cancel`, permission: Permission.VOUCHER_CANCEL },
  { method: 'post', path: `/vouchers/${NO_SUCH}/adjust`, permission: Permission.VOUCHER_OVERRIDE },
  { method: 'get', path: '/voucher-reports', permission: Permission.VOUCHER_REPORTS },
  { method: 'get', path: '/corporate/accounts', permission: Permission.CORPORATE_MANAGE, or: Permission.CORPORATE_SETTLE },
  { method: 'post', path: '/corporate/accounts', permission: Permission.CORPORATE_MANAGE },
  { method: 'get', path: `/corporate/agreements/${NO_SUCH}`, permission: Permission.CORPORATE_MANAGE, or: Permission.CORPORATE_SETTLE },
  { method: 'post', path: `/corporate/agreements/${NO_SUCH}/review-rules`, permission: Permission.CORPORATE_SETTLE },
  { method: 'post', path: `/corporate/accounts/${NO_SUCH}/employees/import`, permission: Permission.CORPORATE_MANAGE },
  { method: 'post', path: `/corporate/agreements/${NO_SUCH}/allowance-runs`, permission: Permission.CORPORATE_MANAGE },
  { method: 'get', path: `/corporate/agreements/${NO_SUCH}/summary`, permission: Permission.CORPORATE_SETTLE },
  { method: 'post', path: `/corporate/agreements/${NO_SUCH}/transactions`, permission: Permission.CORPORATE_SETTLE },
  { method: 'get', path: '/corporate/settlements', permission: Permission.CORPORATE_SETTLE },
  { method: 'post', path: `/corporate/agreements/${NO_SUCH}/settlements`, permission: Permission.CORPORATE_SETTLE },
  { method: 'post', path: `/corporate/settlements/${NO_SUCH}/issue`, permission: Permission.CORPORATE_SETTLE },
  { method: 'post', path: `/corporate/settlements/${NO_SUCH}/paid`, permission: Permission.CORPORATE_SETTLE },
];

runE2e('Vouchers: roles and tenant isolation (e2e)', () => {
  let app: INestApplication;
  const users = {} as Record<StaffRole | 'OUTSIDER' | 'OTHER', UserEntity>;
  let t: TestTenant;
  let tenant2: string;
  let branch2: string;
  let otherTill: string;
  let gift: { id: string; code: string };
  let company: string;
  let agreement: string;
  const api = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);
  const send = (c: Call, user: UserEntity, tenantId: string) => {
    const r = api()[c.method](c.path).set(as(user, tenantId));
    return c.method === 'get' ? r : r.send({});
  };

  beforeAll(async () => {
    process.env.AWS_BUCKET_NAME ??= 'e2e-test-bucket';
    process.env.AWS_ENDPOINT ??= 'http://127.0.0.1:7030';
    process.env.AWS_FORCE_PATH_STYLE ??= 'true';
    process.env.AWS_REGION ??= 'us-east-1';
    process.env.AWS_ACCESS_KEY ??= 'e2e-access-key';
    process.env.AWS_SECRET_KEY ??= 'e2e-secret-key-16ch';
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, CustomersModule, PromotionsModule, LoyaltyModule, PlatformModule, EntitlementsModule, VouchersModule, CorporateModule, VoucherReportsModule, SyncModule]);
    users.OWNER = await makeUser(app, 'roles-owner@example.com');
    users.ADMIN = await makeUser(app, 'roles-admin@example.com');
    users.MANAGER = await makeUser(app, 'roles-manager@example.com');
    users.ACCOUNTANT = await makeUser(app, 'roles-accountant@example.com');
    users.CASHIER = await makeUser(app, 'roles-cashier@example.com');
    users.OUTSIDER = await makeUser(app, 'roles-outsider@example.com');
    users.OTHER = await makeUser(app, 'roles-other@example.com');
    t = await setUpTenant(app, users.OWNER, 'Roles Cafe', 'RC1');
    branch2 = await addBranch(app, users.OWNER, t, 'RC2');
    for (const role of ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'CASHIER'] as const)
      await api().post('/staff').set(as(users.OWNER, t.tenantId)).send({ displayName: role, role, userEmail: users[role].email }).expect(201);
    const t2 = await setUpTenant(app, users.OTHER, 'Other Cafe', 'OC1');
    tenant2 = t2.tenantId;
    otherTill = await pairTerminal(app, users.OTHER, tenant2, t2.branchId, 'X1');
    await db().query(`UPDATE subscription SET "planId" = (SELECT id FROM plan WHERE code = 'CHAIN') WHERE "tenantId" IN ($1, $2)`, [t.tenantId, tenant2]);
    app.get(EntitlementsService).forget();

    // Something real to try to reach from the other restaurant.
    const c = (await api().post('/vouchers/campaigns').set(as(users.OWNER, t.tenantId)).send({ name: 'Gift 2,000', kind: 'STORED_VALUE', purpose: 'GIFT', funding: 'PREPAID', faceValueMinor: 200000, offlinePolicy: 'ONLINE_ONLY' }).expect(201)).body;
    await api().post(`/vouchers/campaigns/${c.id}/status`).set(as(users.OWNER, t.tenantId)).send({ status: 'ACTIVE' }).expect(200);
    gift = (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(users.OWNER, t.tenantId)).send({}).expect(201)).body;
    company = (await api().post('/corporate/accounts').set(as(users.OWNER, t.tenantId)).send({ name: 'Acme Holdings' }).expect(201)).body.id;
    agreement = (await api().post(`/corporate/accounts/${company}/agreements`).set(as(users.OWNER, t.tenantId)).send({ name: 'Staff meals', model: 'PREPAID' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  for (const role of ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT', 'CASHIER'] as const) {
    it(`${role}: allowed calls pass the permission check, the rest get 403`, async () => {
      const has = new Set<string>(DEFAULT_ROLE_PERMISSIONS[role].permissions);
      const wrong: string[] = [];
      for (const c of CALLS) {
        const res = await send(c, users[role], t.tenantId);
        const allowed = has.has(c.permission) || (c.or !== undefined && has.has(c.or));
        if (allowed ? res.status === 403 : res.status !== 403) wrong.push(`${c.method.toUpperCase()} ${c.path}: got ${res.status}, ${allowed ? 'should pass' : 'should be 403'}`);
      }
      expect(wrong).toEqual([]);
    });
  }

  it('the roles split the money work as agreed', () => {
    const p = (r: StaffRole) => new Set<string>(DEFAULT_ROLE_PERMISSIONS[r].permissions);
    // Cashiers take and sell vouchers on the till, and nothing else of the module.
    expect([...p('CASHIER')].filter((x) => x.startsWith('voucher.') || x.startsWith('corporate.'))).toEqual([Permission.VOUCHER_REDEEM, Permission.VOUCHER_SELL]);
    // Managers run campaigns and override on the till, but statements are money work.
    expect(p('MANAGER').has(Permission.VOUCHER_OVERRIDE)).toBe(true);
    expect(p('MANAGER').has(Permission.CORPORATE_SETTLE)).toBe(false);
    // Accountants see figures and handle statements, but do not make vouchers.
    expect(p('ACCOUNTANT').has(Permission.VOUCHER_REPORTS)).toBe(true);
    expect(p('ACCOUNTANT').has(Permission.CORPORATE_SETTLE)).toBe(true);
    expect(p('ACCOUNTANT').has(Permission.VOUCHER_MANAGE)).toBe(false);
  });

  it('someone who is not staff of the restaurant gets nothing', async () => {
    for (const c of CALLS.slice(0, 4)) expect((await send(c, users.OUTSIDER, t.tenantId)).status).toBe(403);
  });

  it('another restaurant cannot reach these vouchers, companies, agreements or figures', async () => {
    const as2 = as(users.OTHER, tenant2);
    await api().get(`/vouchers/${gift.id}`).set(as2).expect(404);
    await api().post(`/vouchers/${gift.id}/adjust`).set(as2).send({ balanceMinor: 1, reason: 'not mine' }).expect(404);
    const printed = await api().post('/vouchers/print').set(as2).send({ ids: [gift.id] });
    expect(JSON.stringify(printed.body)).not.toContain(gift.code);
    await api().get(`/corporate/accounts/${company}`).set(as2).expect(404);
    await api().get(`/corporate/agreements/${agreement}`).set(as2).expect(404);
    await api().get(`/corporate/agreements/${agreement}/summary`).set(as2).expect(404);
    await api().post(`/corporate/agreements/${agreement}/transactions`).set(as2).send({ type: 'DEPOSIT', amountMinor: 100 }).expect(404);
    const report = (await api().get('/voucher-reports').set(as2).expect(200)).body;
    expect(report.gift).toMatchObject({ issuedMinor: 0, outstandingMinor: 0 });
    expect(report.campaigns).toEqual([]);
    expect(report.corporate).toMatchObject({ agreements: 0, prepaidHeldMinor: 0 });
    // A staff member of this restaurant cannot read the other one by switching the tenant header.
    await api().get('/vouchers').set(as(users.MANAGER, tenant2)).expect(403);
  });

  it("another restaurant's till cannot look up, hold or see these vouchers", async () => {
    const bill = { code: gift.code, posOrderId: '01938a6e-0000-7000-8000-990000000001', billTotalMinor: 1000, dueMinor: 1000, lines: [] };
    const look = (await api().post('/sync/vouchers/lookup').set('Authorization', otherTill).send(bill).expect(200)).body;
    expect(look).toMatchObject({ ok: false });
    expect(JSON.stringify(look)).not.toContain(gift.id);
    const held = (await api().post('/sync/vouchers/reserve').set('Authorization', otherTill).send({ ...bill, amountMinor: 1000, idempotencyKey: 'other-till-1' }).expect(200)).body;
    expect(held).toMatchObject({ ok: false });
    const feed = (await api().get('/sync/vouchers').set('Authorization', otherTill).expect(200)).body;
    expect(JSON.stringify(feed)).not.toContain(gift.id);
    const v = (await api().get(`/vouchers/${gift.id}`).set(as(users.OWNER, t.tenantId)).expect(200)).body;
    expect(v.balanceMinor).toBe(200000);
  });

  it('a branch manager sees only their branch in the report', async () => {
    const mgr = await makeUser(app, 'roles-branch-manager@example.com');
    await api().post('/staff').set(as(users.OWNER, t.tenantId)).send({ displayName: 'Branch boss', role: 'MANAGER', userEmail: mgr.email, branchId: branch2 }).expect(201);
    const r = (await api().get(`/voucher-reports?branchId=${t.branchId}`).set(as(mgr, t.tenantId)).expect(200)).body;
    expect(r.period.branchId).toBe(branch2); // the asked-for branch is ignored
    expect(r.corporate).toBeNull(); // company money is for the head office
  });

  it('the owner changes what a role may do; it takes effect at once and is in the audit log', async () => {
    const mgr = DEFAULT_ROLE_PERMISSIONS.MANAGER;
    const without = mgr.permissions.filter((p) => p !== Permission.VOUCHER_MANAGE);
    await api().put('/role-permissions/ADMIN').set(as(users.ADMIN, t.tenantId)).send({ permissions: [], maxDiscountPercent: 0 }).expect(403); // not your own role
    await api().put('/role-permissions/MANAGER').set(as(users.MANAGER, t.tenantId)).send({ permissions: without, maxDiscountPercent: 100 }).expect(403);
    await api().put('/role-permissions/MANAGER').set(as(users.OWNER, t.tenantId)).send({ permissions: without, maxDiscountPercent: 100 }).expect(200);
    await api().post('/vouchers/campaigns').set(as(users.MANAGER, t.tenantId)).send({}).expect(403);
    const logged = (await db().query(`SELECT detail FROM audit_log WHERE "tenantId" = $1 AND action = 'role_permissions.updated' AND "entityId" = 'MANAGER'`, [t.tenantId])) as { detail: { removed: string[] } }[];
    expect(logged[0]!.detail.removed).toEqual([Permission.VOUCHER_MANAGE]);
    await api().put('/role-permissions/MANAGER').set(as(users.OWNER, t.tenantId)).send({ permissions: mgr.permissions, maxDiscountPercent: mgr.maxDiscountPercent }).expect(200);
    await api().post('/vouchers/campaigns').set(as(users.MANAGER, t.tenantId)).send({}).expect(400);
  });
});

/**
 * End-to-end test of the Stage 2 multi-tenant core against a real PostgreSQL.
 *
 * Needs an empty database. It drops the schema and runs the migrations, so
 * NEVER point it at a database you care about. Run with:
 *   $env:E2E_DATABASE="true"; pnpm --filter @dineflow/api test:e2e   (PowerShell)
 * using the DB_* variables from apps/api/.env (DB_NAME should be a test database).
 */
import { ClassSerializerInterceptor, Injectable, ValidationPipe, type CanActivate, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Permission, StaffRole, TENANT_HEADER, TerminalStatus } from '@dineflow/shared-types';
import { buildDataSourceOptions } from '../src/database/data-source.options.js';
import { CryptoModule } from '../src/crypto/crypto.module.js';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { IS_PUBLIC_KEY } from '../src/auth/decorators/public.decorator.js';

/** Stands in for the cookie JWT guard: the test says who is logged in with a header. */
@Injectable()
class TestAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const req = context.switchToHttp().getRequest();
    const id = req.headers['x-test-user'];
    if (!id) return false;
    req.user = { id };
    return true;
  }
}

const run = process.env.E2E_DATABASE === 'true' ? describe : describe.skip;

run('Stage 2: tenants, branches, terminals, staff (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let outsider: UserEntity;
  let manager: UserEntity;

  beforeAll(async () => {
    process.env.SHA_SECRET ??= 'e2e-test-secret';
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        TypeOrmModule.forRoot({
          ...buildDataSourceOptions((key) => process.env[key]),
          dropSchema: true,
          migrationsRun: true,
        }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
        CryptoModule,
        TenancyModule,
      ],
      providers: [{ provide: APP_GUARD, useClass: TestAuthGuard }],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
    await app.init();

    const users = app.get(DataSource).getRepository(UserEntity);
    const make = (email: string, firstName: string) =>
      users.save(users.create({ email, firstName, lastName: 'Test', passwordHash: null }));
    owner = await make('owner@example.com', 'Owner');
    outsider = await make('outsider@example.com', 'Outsider');
    manager = await make('manager@example.com', 'Manager');
  });

  afterAll(async () => {
    await app?.close();
  });

  const as = (user: UserEntity, tenantId?: string) => {
    const headers: Record<string, string> = { 'x-test-user': user.id };
    if (tenantId) headers[TENANT_HEADER] = tenantId;
    return headers;
  };

  it('runs the whole set-up flow and keeps tenants apart', async () => {
    const server = app.getHttpServer();

    // 1. Owner creates a tenant and becomes its OWNER.
    const created = await request(server)
      .post('/tenants')
      .set(as(owner))
      .send({ name: 'Lanka Spice', countryCode: 'LK', currencyCode: 'LKR', timeZone: 'Asia/Colombo' })
      .expect(201);
    const tenantId: string = created.body.tenant.id;
    expect(created.body.role).toBe(StaffRole.OWNER);
    expect(created.body.tenant.slug).toBe('lanka-spice');

    // 2. Tax profile: Sri Lanka TIN must be 9 digits.
    await request(server)
      .post('/tax-profiles')
      .set(as(owner, tenantId))
      .send({ legalName: 'Lanka Spice (Pvt) Ltd', registeredAddress: '12 Galle Road, Colombo 03', tin: '12345', vatRegistered: true })
      .expect(400);
    const profile = await request(server)
      .post('/tax-profiles')
      .set(as(owner, tenantId))
      .send({ legalName: 'Lanka Spice (Pvt) Ltd', registeredAddress: '12 Galle Road, Colombo 03', tin: '123 456 789', vatRegistered: true })
      .expect(201);
    expect(profile.body.tin).toBe('123456789');

    // 3. Branch with a code; codes are unique per tenant.
    const branch = await request(server)
      .post('/branches')
      .set(as(owner, tenantId))
      .send({ name: 'Colombo 03', code: 'br03', address: '12 Galle Road, Colombo 03', taxProfileId: profile.body.id })
      .expect(201);
    expect(branch.body.code).toBe('BR03');
    // Tax invoices are numbered per branch in the cloud: QQQQ defaults to the branch code.
    expect(branch.body.invoiceSeriesCode).toBe('BR03');
    await request(server)
      .post('/branches')
      .set(as(owner, tenantId))
      .send({ name: 'Dup', code: 'BR03', address: 'Somewhere 1', taxProfileId: profile.body.id })
      .expect(409);

    // 4. A terminal has a code for its receipts, and no tax invoice series of its own.
    const terminal = await request(server)
      .post('/terminals')
      .set(as(owner, tenantId))
      .send({ branchId: branch.body.id, name: 'Front till', code: 't1' })
      .expect(201);
    expect(terminal.body.code).toBe('T1');
    expect(terminal.body).not.toHaveProperty('invoiceSeriesCode');
    expect(terminal.body.status).toBe(TerminalStatus.UNPAIRED);
    expect(terminal.body).not.toHaveProperty('deviceSecretHash');

    // 5. Pairing: one-time code, device secret returned once, code cannot be reused.
    const code = await request(server)
      .post(`/terminals/${terminal.body.id}/pairing-code`)
      .set(as(owner, tenantId))
      .expect(201);
    await request(server).post('/terminals/pair').send({ pairingCode: 'WRONG234' }).expect(401);
    const paired = await request(server)
      .post('/terminals/pair')
      .send({ pairingCode: code.body.pairingCode, deviceLabel: 'TILL-PC-01' })
      .expect(200);
    expect(paired.body).toMatchObject({ tenantId, branchId: branch.body.id, terminalCode: 'T1' });
    await request(server).post('/terminals/pair').send({ pairingCode: code.body.pairingCode }).expect(401);

    const deviceAuth = `Device ${paired.body.terminalId}.${paired.body.deviceSecret}`;
    const me = await request(server).get('/terminals/me').set('Authorization', deviceAuth).expect(200);
    expect(me.body.status).toBe(TerminalStatus.ACTIVE);
    expect(me.body.deviceSecretHash).toBeUndefined();
    expect(Array.isArray(me.body.features)).toBe(true);
    await request(server).get('/terminals/me').set('Authorization', `Device ${paired.body.terminalId}.nope`).expect(401);

    // 6. Staff: a branch manager linked to a login, with a PIN.
    const staff = await request(server)
      .post('/staff')
      .set(as(owner, tenantId))
      .send({ displayName: 'Nimal', role: StaffRole.MANAGER, branchId: branch.body.id, userEmail: 'manager@example.com' })
      .expect(201);
    await request(server).put(`/staff/${staff.body.id}/pin`).set(as(owner, tenantId)).send({ pin: '1234' }).expect(400);
    await request(server).put(`/staff/${staff.body.id}/pin`).set(as(owner, tenantId)).send({ pin: '2580' }).expect(204);
    const staffList = await request(server).get('/staff').set(as(owner, tenantId)).expect(200);
    expect(staffList.body.every((s: Record<string, unknown>) => !('pinHash' in s))).toBe(true);

    // The paired till downloads its branch's staff, with PIN hashes, for offline sign-in.
    const tillStaff = await request(server).get('/terminals/me/staff').set('Authorization', deviceAuth).expect(200);
    expect(tillStaff.body.branchId).toBe(branch.body.id);
    const nimal = tillStaff.body.staff.find((s: { id: string }) => s.id === staff.body.id);
    expect(nimal.pinHash).toMatch(/^\$2[aby]\$/);
    expect(tillStaff.body.roles.map((r: { role: string }) => r.role)).toContain(StaffRole.CASHIER);
    // An accountant works only in the back office: no PIN hash ever reaches a till.
    const accountant = await request(server)
      .post('/staff')
      .set(as(owner, tenantId))
      .send({ displayName: 'Kamala', role: StaffRole.ACCOUNTANT, branchId: null })
      .expect(201);
    await request(server).put(`/staff/${accountant.body.id}/pin`).set(as(owner, tenantId)).send({ pin: '3691' }).expect(204);
    const tillStaff2 = await request(server).get('/terminals/me/staff').set('Authorization', deviceAuth).expect(200);
    expect(tillStaff2.body.staff.some((s: { id: string }) => s.id === accountant.body.id)).toBe(false);
    // A manager may create an accountant (lower rank), but not the other way round.
    await request(server)
      .post('/staff')
      .set(as(manager, tenantId))
      .send({ displayName: 'Ruwan', role: StaffRole.ACCOUNTANT, branchId: branch.body.id })
      .expect(201);
    await request(server).get('/terminals/me/staff').set(as(owner, tenantId)).expect(401);

    // The manager cannot create an admin, and cannot touch tax profiles.
    await request(server)
      .post('/staff')
      .set(as(manager, tenantId))
      .send({ displayName: 'X', role: StaffRole.ADMIN, branchId: branch.body.id })
      .expect(403);
    await request(server).get('/tax-profiles').set(as(manager, tenantId)).expect(403);

    // 7. Tenant isolation: an outsider gets 403 for this tenant, and the
    //    outsider's own tenant cannot see this tenant's branch.
    await request(server).get('/branches').set(as(outsider, tenantId)).expect(403);
    const other = await request(server)
      .post('/tenants')
      .set(as(outsider))
      .send({ name: 'Other Cafe', countryCode: 'LK', currencyCode: 'LKR', timeZone: 'Asia/Colombo' })
      .expect(201);
    const otherBranches = await request(server).get('/branches').set(as(outsider, other.body.tenant.id)).expect(200);
    expect(otherBranches.body).toEqual([]);
    await request(server).get(`/branches/${branch.body.id}`).set(as(outsider, other.body.tenant.id)).expect(404);

    // 8. Disabling the terminal kills its device secret, and it cannot be paired again.
    const disabled = await request(server)
      .post(`/terminals/${terminal.body.id}/disable`)
      .set(as(owner, tenantId))
      .send({ reason: 'Replaced by a new PC' })
      .expect(200);
    expect(disabled.body.status).toBe(TerminalStatus.DISABLED);
    await request(server).get('/terminals/me').set('Authorization', deviceAuth).expect(401);
    await request(server).get('/terminals/me/staff').set('Authorization', deviceAuth).expect(401);
    await request(server).post(`/terminals/${terminal.body.id}/pairing-code`).set(as(owner, tenantId)).expect(400);
    const lost = await request(server)
      .post(`/terminals/${terminal.body.id}/report-lost`)
      .set(as(owner, tenantId))
      .send({})
      .expect(200);
    expect(lost.body.status).toBe(TerminalStatus.LOST);

    // 9. Permission lists: defaults, a tenant change bumps the version, OWNER is fixed,
    //    and a manager cannot change them.
    const defaults = await request(server).get('/role-permissions').set(as(manager, tenantId)).expect(200);
    const cashier = defaults.body.find((r: { role: string }) => r.role === StaffRole.CASHIER);
    expect(cashier).toMatchObject({ version: 0, maxDiscountPercent: 10 });
    expect(cashier.permissions).not.toContain(Permission.REFUND_ISSUE);
    const changed = await request(server)
      .put(`/role-permissions/${StaffRole.CASHIER}`)
      .set(as(owner, tenantId))
      .send({ permissions: [...cashier.permissions, Permission.REFUND_ISSUE], maxDiscountPercent: 15 })
      .expect(200);
    expect(changed.body).toMatchObject({ version: 1, maxDiscountPercent: 15 });
    expect(changed.body.permissions).toContain(Permission.REFUND_ISSUE);
    await request(server)
      .put(`/role-permissions/${StaffRole.CASHIER}`)
      .set(as(owner, tenantId))
      .send({ permissions: ['not.a.permission'], maxDiscountPercent: 0 })
      .expect(400);
    await request(server)
      .put(`/role-permissions/${StaffRole.OWNER}`)
      .set(as(owner, tenantId))
      .send({ permissions: [], maxDiscountPercent: 0 })
      .expect(400);
    await request(server)
      .put(`/role-permissions/${StaffRole.WAITER}`)
      .set(as(manager, tenantId))
      .send({ permissions: [], maxDiscountPercent: 0 })
      .expect(403);
    // The other tenant still sees the defaults.
    const otherPerms = await request(server).get('/role-permissions').set(as(outsider, other.body.tenant.id)).expect(200);
    expect(otherPerms.body.find((r: { role: string }) => r.role === StaffRole.CASHIER).version).toBe(0);
  });
});

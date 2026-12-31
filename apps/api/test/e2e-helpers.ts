/**
 * Shared set-up for the end-to-end tests (Stage 5 onwards). Each test file
 * DROPS the test database schema and rebuilds it with the migrations.
 */
import { ClassSerializerInterceptor, Injectable, ValidationPipe, type CanActivate, type ExecutionContext, type INestApplication, type Type } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { TENANT_HEADER } from '@dineflow/shared-types';
import { buildDataSourceOptions } from '../src/database/data-source.options.js';
import { CryptoModule } from '../src/crypto/crypto.module.js';
import { localDateOf } from '../src/reservations/zoned-time.js';
import { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { IS_PUBLIC_KEY } from '../src/auth/decorators/public.decorator.js';

/** Stands in for the cookie JWT guard: the test says who is logged in with a header. */
@Injectable()
class TestAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;
    const req = context.switchToHttp().getRequest();
    const id = req.headers['x-test-user'];
    if (!id) return false;
    req.user = { id };
    return true;
  }
}

/** The day it is at the test restaurants (Sri Lanka), which is not the UTC day between 18:30 and midnight UTC. */
export const shopDate = (at: Date = new Date()): string => localDateOf(at, 'Asia/Colombo');

/** describe() that runs only when E2E_DATABASE=true (it needs a throw-away PostgreSQL). */
export function runE2e(name: string, fn: () => void): void {
  if (process.env.E2E_DATABASE === 'true') describe(name, fn);
  else describe.skip(name, fn);
}

export async function createTestApp(modules: Type<unknown>[]): Promise<INestApplication> {
  process.env.SHA_SECRET ??= 'e2e-test-secret';
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      TypeOrmModule.forRoot({ ...buildDataSourceOptions((key) => process.env[key]), dropSchema: true, migrationsRun: true }),
      ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }]),
      CryptoModule,
      ...modules,
    ],
    providers: [{ provide: APP_GUARD, useClass: TestAuthGuard }],
  }).compile();
  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  await app.init();
  return app;
}

export async function makeUser(app: INestApplication, email: string): Promise<UserEntity> {
  const users = app.get(DataSource).getRepository(UserEntity);
  return users.save(users.create({ email, firstName: email.split('@')[0]!, lastName: 'Test', passwordHash: null }));
}

export const as = (user: UserEntity, tenantId?: string) => {
  const headers: Record<string, string> = { 'x-test-user': user.id };
  if (tenantId) headers[TENANT_HEADER] = tenantId;
  return headers;
};

export interface TestTenant {
  tenantId: string;
  profileId: string;
  branchId: string;
}

/** Tenant (LK, LKR), tax profile and one branch. */
export async function setUpTenant(app: INestApplication, user: UserEntity, name: string, branchCode: string): Promise<TestTenant> {
  const server = app.getHttpServer();
  const t = await request(server)
    .post('/tenants')
    .set(as(user))
    .send({ name, countryCode: 'LK', currencyCode: 'LKR', timeZone: 'Asia/Colombo' })
    .expect(201);
  const tenantId: string = t.body.tenant.id;
  const profile = await request(server)
    .post('/tax-profiles')
    .set(as(user, tenantId))
    .send({ legalName: `${name} (Pvt) Ltd`, registeredAddress: '1 Main Street, Colombo', tin: '123456789', vatRegistered: true })
    .expect(201);
  const branch = await request(server)
    .post('/branches')
    .set(as(user, tenantId))
    .send({ name: `${name} ${branchCode}`, code: branchCode, address: '1 Main Street, Colombo', taxProfileId: profile.body.id })
    .expect(201);
  return { tenantId, profileId: profile.body.id, branchId: branch.body.id };
}

export async function addBranch(app: INestApplication, user: UserEntity, t: TestTenant, code: string): Promise<string> {
  const branch = await request(app.getHttpServer())
    .post('/branches')
    .set(as(user, t.tenantId))
    .send({ name: `Branch ${code}`, code, address: '2 Side Street, Kandy', taxProfileId: t.profileId })
    .expect(201);
  return branch.body.id;
}

/** Creates a terminal in the branch, pairs it, and returns its Authorization header value. */
export async function pairTerminal(app: INestApplication, user: UserEntity, tenantId: string, branchId: string, code: string): Promise<string> {
  const server = app.getHttpServer();
  const terminal = await request(server).post('/terminals').set(as(user, tenantId)).send({ branchId, name: `Till ${code}`, code }).expect(201);
  const pairing = await request(server).post(`/terminals/${terminal.body.id}/pairing-code`).set(as(user, tenantId)).expect(201);
  const paired = await request(server).post('/terminals/pair').send({ pairingCode: pairing.body.pairingCode }).expect(200);
  return `Device ${paired.body.terminalId}.${paired.body.deviceSecret}`;
}

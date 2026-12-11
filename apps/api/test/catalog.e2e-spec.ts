/**
 * End-to-end test of the Stage 3 menu and catalog against a real PostgreSQL.
 * Same set-up and warning as tenancy.e2e-spec.ts: it DROPS the schema.
 *   $env:E2E_DATABASE="true"; pnpm --filter @dineflow/api test:e2e   (PowerShell)
 */
import { ClassSerializerInterceptor, Injectable, ValidationPipe, type CanActivate, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { StaffRole, TENANT_HEADER } from '@dineflow/shared-types';
import { buildDataSourceOptions } from '../src/database/data-source.options.js';
import { CryptoModule } from '../src/crypto/crypto.module.js';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { IS_PUBLIC_KEY } from '../src/auth/decorators/public.decorator.js';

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

const run = process.env.E2E_DATABASE === 'true' ? describe : describe.skip;

run('Stage 3: menu and catalog (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;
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
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }]),
        CryptoModule,
        TenancyModule,
        CatalogModule,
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
    owner = await make('menu-owner@example.com', 'Owner');
    rival = await make('rival@example.com', 'Rival');
    manager = await make('menu-manager@example.com', 'Manager');
  });

  afterAll(async () => {
    await app?.close();
  });

  const as = (user: UserEntity, tenantId?: string) => {
    const headers: Record<string, string> = { 'x-test-user': user.id };
    if (tenantId) headers[TENANT_HEADER] = tenantId;
    return headers;
  };

  async function setUpTenant(user: UserEntity, name: string, code: string) {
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
      .send({ name: `${name} main`, code, address: '1 Main Street, Colombo', taxProfileId: profile.body.id })
      .expect(201);
    return { tenantId, branchId: branch.body.id as string, profileId: profile.body.id as string };
  }

  it('builds a 50-item menu, prices it per branch and keeps tenants apart', async () => {
    const server = app.getHttpServer();
    const { tenantId, branchId, profileId } = await setUpTenant(owner, 'Lanka Spice', 'BR01');
    const other = await request(server)
      .post('/branches')
      .set(as(owner, tenantId))
      .send({ name: 'Kandy', code: 'BR02', address: '5 Hill Street, Kandy', taxProfileId: profileId })
      .expect(201);
    const branch2: string = other.body.id;

    // The country pack tells the screens which tax categories and units exist.
    const pack = await request(server).get('/tax/pack').set(as(owner, tenantId)).expect(200);
    expect(pack.body.countryCode).toBe('LK');
    expect(pack.body.rates.some((r: { category: string; rateBasisPoints: number }) => r.category === 'STANDARD')).toBe(true);

    // Categories.
    const cats: string[] = [];
    for (const [i, name] of ['Rice', 'Kottu', 'Drinks', 'Desserts', 'Short eats'].entries()) {
      const c = await request(server).post('/menu/categories').set(as(owner, tenantId)).send({ name, sortOrder: i }).expect(201);
      cats.push(c.body.id);
    }

    // A modifier group: choose 0 to 2 extras.
    const group = await request(server)
      .post('/menu/modifier-groups')
      .set(as(owner, tenantId))
      .send({ name: 'Extras', minSelect: 0, maxSelect: 2, modifiers: [{ name: 'Egg', priceMinor: 15000 }, { name: 'Cheese', priceMinor: 20000 }] })
      .expect(201);
    expect(group.body.modifiers).toHaveLength(2);
    await request(server)
      .post('/menu/modifier-groups')
      .set(as(owner, tenantId))
      .send({ name: 'Bad', minSelect: 3, maxSelect: 2, modifiers: [{ name: 'A', priceMinor: 0 }] })
      .expect(400);

    // 50 products. Money is whole cents (minor units); a decimal price is refused.
    const base = { taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE' };
    await request(server)
      .post('/menu/products')
      .set(as(owner, tenantId))
      .send({ ...base, categoryId: cats[0], name: 'Bad price', priceMinor: 12.5 })
      .expect(400);
    await request(server)
      .post('/menu/products')
      .set(as(owner, tenantId))
      .send({ ...base, categoryId: cats[0], name: 'Bad unit', priceMinor: 100, unitCode: 'BUCKET' })
      .expect(400);
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) {
      const p = await request(server)
        .post('/menu/products')
        .set(as(owner, tenantId))
        .send({ ...base, categoryId: cats[i % 5], name: `Item ${i + 1}`, priceMinor: 50000 + i * 1000, sku: `SKU-${i + 1}` })
        .expect(201);
      ids.push(p.body.id);
    }
    // SKU is unique within a tenant.
    await request(server)
      .post('/menu/products')
      .set(as(owner, tenantId))
      .send({ ...base, categoryId: cats[0], name: 'Dup', priceMinor: 100, sku: 'SKU-1' })
      .expect(409);

    // A product with sizes and the Extras group.
    const kottu = await request(server)
      .post('/menu/products')
      .set(as(owner, tenantId))
      .send({
        ...base,
        categoryId: cats[1],
        name: 'Chicken kottu',
        priceMinor: 120000,
        variants: [{ name: 'Regular', priceMinor: 120000 }, { name: 'Large', priceMinor: 160000 }],
        modifierGroupIds: [group.body.id],
      })
      .expect(201);
    expect(kottu.body.variants.map((v: { name: string }) => v.name)).toEqual(['Regular', 'Large']);
    expect(kottu.body.modifierGroupIds).toEqual([group.body.id]);
    const large = kottu.body.variants[1].id as string;

    const all = await request(server).get('/menu/products').set(as(owner, tenantId)).expect(200);
    expect(all.body).toHaveLength(51);

    // Branch 1 sells Item 1 at its own price, does not sell Item 2, and has no Large kottu.
    await request(server).put(`/branches/${branchId}/products/${ids[0]}`).set(as(owner, tenantId)).send({ priceMinor: 55500, available: true }).expect(200);
    await request(server).put(`/branches/${branchId}/products/${ids[1]}`).set(as(owner, tenantId)).send({ available: false }).expect(200);
    await request(server)
      .put(`/branches/${branchId}/products/${kottu.body.id}`)
      .set(as(owner, tenantId))
      .send({ variantId: large, available: false })
      .expect(200);

    const menu1 = await request(server).get(`/branches/${branchId}/menu`).set(as(owner, tenantId)).expect(200);
    expect(menu1.body.currencyCode).toBe('LKR');
    expect(menu1.body.products).toHaveLength(50);
    expect(menu1.body.products.find((p: { id: string }) => p.id === ids[0]).priceMinor).toBe(55500);
    expect(menu1.body.products.some((p: { id: string }) => p.id === ids[1])).toBe(false);
    const k1 = menu1.body.products.find((p: { id: string }) => p.id === kottu.body.id);
    expect(k1.variants.map((v: { name: string }) => v.name)).toEqual(['Regular']);
    expect(menu1.body.modifierGroups[0].modifiers).toHaveLength(2);

    // Types and portions: each combination is a variant with its own full price.
    const rice = await request(server)
      .post('/menu/products')
      .set(as(owner, tenantId))
      .send({
        ...base,
        categoryId: cats[1],
        name: 'Fried rice',
        priceMinor: 75000,
        option1Name: 'Type',
        option2Name: 'Portion',
        variants: [
          { name: 'Chicken · Normal', priceMinor: 95000, option1: 'Chicken', option2: 'Normal' },
          { name: 'Chicken · Full', priceMinor: 145000, option1: 'Chicken', option2: 'Full' },
          { name: 'Egg · Normal', priceMinor: 75000, option1: 'Egg', option2: 'Normal' },
        ],
      })
      .expect(201);
    expect(rice.body).toMatchObject({ option1Name: 'Type', option2Name: 'Portion' });
    const riceMenu = (await request(server).get(`/branches/${branchId}/menu`).set(as(owner, tenantId)).expect(200)).body.products.find(
      (p: { id: string }) => p.id === rice.body.id,
    );
    expect(riceMenu.options).toEqual([
      { name: 'Type', values: ['Chicken', 'Egg'] },
      { name: 'Portion', values: ['Normal', 'Full'] },
    ]);
    expect(riceMenu.variants[1]).toMatchObject({ option1: 'Chicken', option2: 'Full', priceMinor: 145000 });
    // Every variant must say its type and portion, and no combination may appear twice.
    const missing = await request(server)
      .patch(`/menu/products/${rice.body.id}`)
      .set(as(owner, tenantId))
      .send({ variants: [{ name: 'Mix', priceMinor: 1, option1: 'Mix' }] })
      .expect(400);
    expect(missing.body.message).toMatch(/needs a Portion/);
    await request(server)
      .patch(`/menu/products/${rice.body.id}`)
      .set(as(owner, tenantId))
      .send({ variants: [{ name: 'A', priceMinor: 1, option1: 'Egg', option2: 'Full' }, { name: 'B', priceMinor: 2, option1: 'egg', option2: 'full' }] })
      .expect(400);
    // Saving the grid again keeps the variant ids, so branch prices and price history stay.
    const chickenFull = rice.body.variants[1].id as string;
    const again = await request(server)
      .patch(`/menu/products/${rice.body.id}`)
      .set(as(owner, tenantId))
      .send({ variants: [{ id: chickenFull, name: 'Chicken · Full', priceMinor: 150000, option1: 'Chicken', option2: 'Full' }] })
      .expect(200);
    expect(again.body.variants).toEqual([expect.objectContaining({ id: chickenFull, priceMinor: 150000 })]);
    await request(server).delete(`/menu/products/${rice.body.id}`).set(as(owner, tenantId)).expect(200);

    // Branch 2 is untouched: default prices, all 51 items.
    const menu2 = await request(server).get(`/branches/${branch2}/menu`).set(as(owner, tenantId)).expect(200);
    expect(menu2.body.products).toHaveLength(51);
    expect(menu2.body.products.find((p: { id: string }) => p.id === ids[0]).priceMinor).toBe(50000);

    // Every price change is kept: default price changed twice, plus branch 1's own price.
    await request(server).patch(`/menu/products/${ids[0]}`).set(as(owner, tenantId)).send({ priceMinor: 52000 }).expect(200);
    await request(server).patch(`/menu/products/${ids[0]}`).set(as(owner, tenantId)).send({ name: 'Item 1 renamed' }).expect(200);
    const history = await request(server).get(`/menu/products/${ids[0]}/price-history`).set(as(owner, tenantId)).expect(200);
    const moves = history.body.map((h: { branchId: string | null; oldPriceMinor: number | null; newPriceMinor: number }) => [
      h.branchId === null ? 'default' : 'branch',
      h.oldPriceMinor,
      h.newPriceMinor,
    ]);
    expect(moves).toEqual(
      expect.arrayContaining([
        ['default', null, 50000],
        ['default', 50000, 52000],
        ['branch', null, 55500],
      ]),
    );
    expect(moves).toHaveLength(3); // a rename is not a price change

    // Archive, never delete: the item leaves the menu but stays readable for old orders.
    await request(server).delete(`/menu/products/${ids[49]}`).set(as(owner, tenantId)).expect(200);
    const gone = await request(server).get(`/branches/${branch2}/menu`).set(as(owner, tenantId)).expect(200);
    expect(gone.body.products).toHaveLength(50);
    const archived = await request(server).get(`/menu/products/${ids[49]}`).set(as(owner, tenantId)).expect(200);
    expect(archived.body.archivedAt).not.toBeNull();
    // A category with active products cannot be archived.
    await request(server).delete(`/menu/categories/${cats[0]}`).set(as(owner, tenantId)).expect(400);

    // A manager tied to branch 1 sets branch 1 prices, but cannot edit the shared menu or branch 2.
    await request(server)
      .post('/staff')
      .set(as(owner, tenantId))
      .send({ displayName: 'Nimal', role: StaffRole.MANAGER, branchId, userEmail: 'menu-manager@example.com' })
      .expect(201);
    await request(server).put(`/branches/${branchId}/products/${ids[2]}`).set(as(manager, tenantId)).send({ priceMinor: 1, available: true }).expect(200);
    await request(server).put(`/branches/${branch2}/products/${ids[2]}`).set(as(manager, tenantId)).send({ available: false }).expect(403);
    await request(server).get(`/branches/${branch2}/menu`).set(as(manager, tenantId)).expect(403);
    await request(server).post('/menu/categories').set(as(manager, tenantId)).send({ name: 'Nope' }).expect(403);
    await request(server).patch(`/menu/products/${ids[2]}`).set(as(manager, tenantId)).send({ priceMinor: 1 }).expect(403);

    // Tenant isolation: a second tenant sees none of this and cannot touch it.
    const rivalSide = await setUpTenant(rival, 'Rival Foods', 'RV01');
    const rivalList = await request(server).get('/menu/products').set(as(rival, rivalSide.tenantId)).expect(200);
    expect(rivalList.body).toHaveLength(0);
    await request(server).get(`/menu/products/${ids[0]}`).set(as(rival, rivalSide.tenantId)).expect(404);
    await request(server).patch(`/menu/products/${ids[0]}`).set(as(rival, rivalSide.tenantId)).send({ name: 'Hacked' }).expect(404);
    await request(server)
      .put(`/branches/${rivalSide.branchId}/products/${ids[0]}`)
      .set(as(rival, rivalSide.tenantId))
      .send({ available: false })
      .expect(400);
    await request(server)
      .post('/menu/products')
      .set(as(rival, rivalSide.tenantId))
      .send({ ...base, categoryId: cats[0], name: 'Steal category', priceMinor: 100 })
      .expect(400);
    await request(server).get(`/branches/${branchId}/menu`).set(as(rival, tenantId)).expect(403);
  });

  it('keeps a portions and types list per restaurant: standard at first, then edited', async () => {
    const server = app.getHttpServer();
    const { tenantId } = await setUpTenant(owner, 'Portion House', 'PH01');
    const first = await request(server).get('/menu/option-presets').set(as(owner, tenantId)).expect(200);
    const portions = (rows: { kind: string; name: string }[]) => rows.filter((r) => r.kind === 'PORTION').map((r) => r.name);
    expect(portions(first.body)).toEqual(['Small', 'Regular', 'Large', 'Normal', 'Full', 'Half']);

    const added = await request(server).post('/menu/option-presets').set(as(owner, tenantId)).send({ kind: 'PORTION', name: '4 portions' }).expect(201);
    await request(server).post('/menu/option-presets').set(as(owner, tenantId)).send({ kind: 'PORTION', name: 'full' }).expect(409);
    await request(server).post('/menu/option-presets').set(as(owner, tenantId)).send({ kind: 'SIZE', name: 'X' }).expect(400);
    await request(server).patch(`/menu/option-presets/${added.body.id}`).set(as(owner, tenantId)).send({ name: 'Family', sortOrder: 0 }).expect(200);
    const small = first.body.find((r: { name: string }) => r.name === 'Small');
    await request(server).delete(`/menu/option-presets/${small.id}`).set(as(owner, tenantId)).expect(200);
    const after = await request(server).get('/menu/option-presets').set(as(owner, tenantId)).expect(200);
    expect(portions(after.body)).toEqual(['Family', 'Regular', 'Large', 'Normal', 'Full', 'Half']);

    // Another restaurant has its own list and cannot touch this one.
    const rivalSide = await setUpTenant(rival, 'Rival Portions', 'RP01');
    const theirs = await request(server).get('/menu/option-presets').set(as(rival, rivalSide.tenantId)).expect(200);
    expect(portions(theirs.body)).toContain('Small');
    await request(server).delete(`/menu/option-presets/${added.body.id}`).set(as(rival, rivalSide.tenantId)).expect(404);
  });
});

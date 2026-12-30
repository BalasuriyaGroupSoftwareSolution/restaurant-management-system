/** A till marks an item sold out for its branch, and puts it back. Real PostgreSQL. */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Sold out from the till (e2e)', () => {
  let app: INestApplication;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule]);
  });
  afterAll(async () => {
    await app?.close();
  });

  const item = async (owner: Parameters<typeof as>[0], tenantId: string) => {
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Rice' }).expect(201)).body.id as string;
    const p = { categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Fried rice', priceMinor: 100000 };
    return (await api().post('/menu/products').set(as(owner, tenantId)).send(p).expect(201)).body.id as string;
  };

  it('hides the item in this branch only, keeps its own price, and never touches another restaurant', async () => {
    const owner = await makeUser(app, 'so-owner@example.com');
    const t = await setUpTenant(app, owner, 'Sold Out Cafe', 'SO1');
    const till = await pairTerminal(app, owner, t.tenantId, t.branchId, 'T1');
    const id = await item(owner, t.tenantId);
    const rival = await makeUser(app, 'so-rival@example.com');
    const r = await setUpTenant(app, rival, 'Rival Cafe', 'SO2');
    const rivalItem = await item(rival, r.tenantId);

    await api().put(`/branches/${t.branchId}/products/${id}`).set(as(owner, t.tenantId)).send({ priceMinor: 55500, available: true }).expect(200);
    const set = (productId: string, soldOut: unknown) => api().post('/terminals/me/sold-out').set('Authorization', till).send({ productId, soldOut });
    const onMenu = async () => (await api().get(`/branches/${t.branchId}/menu`).set(as(owner, t.tenantId)).expect(200)).body.products as { id: string; priceMinor: number }[];

    await api().post('/terminals/me/sold-out').send({ productId: id, soldOut: true }).expect(401);
    await set(id, 'yes').expect(400);
    await set(rivalItem, true).expect(400);
    await set(id, true).expect(204);
    expect(await onMenu()).toEqual([]);
    await set(id, false).expect(204);
    expect(await onMenu()).toMatchObject([{ id, priceMinor: 55500 }]);
  });
});

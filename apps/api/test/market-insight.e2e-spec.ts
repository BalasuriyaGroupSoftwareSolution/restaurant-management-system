/**
 * E8 market insights: the owner records other restaurants' public prices;
 * the comparison only uses what was entered and says so. Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { MarketInsightModule } from '../src/market-insight/market-insight.module.js';
import { MarketInsightService } from '../src/market-insight/market-insight.service.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Market insights from public prices (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let rivalTenant: string;
  let kottu: string;
  let rice: string;
  const api = () => request(app.getHttpServer());
  const grant = (t: string, by: UserEntity) => app.get(EntitlementsService).changeTenantFeature(by.id, t, 'market_insights.basic', { status: 'ACTIVE', source: 'GRANT', note: 'e2e' });

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, MarketInsightModule]);
    owner = await makeUser(app, 'mk-owner@example.com');
    cashier = await makeUser(app, 'mk-cashier@example.com');
    rival = await makeUser(app, 'mk-rival@example.com');
    tenantId = (await setUpTenant(app, owner, 'Market Cafe', 'MK1')).tenantId;
    rivalTenant = (await setUpTenant(app, rival, 'Rival Market', 'MR1')).tenantId;
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    kottu = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Kottu', priceMinor: 120000, variants: [{ name: 'Regular', priceMinor: 120000 }, { name: 'Large', priceMinor: 160000 }] }).expect(201)).body.id;
    rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name: 'Fried rice', priceMinor: 90000 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('needs the module; owners record public prices, a cashier cannot', async () => {
    await api().get('/market/comparison').set(as(owner, tenantId)).expect(403);
    await grant(tenantId, owner);
    await api().post('/market/competitors').set(as(cashier, tenantId)).send({ name: 'Hotel de Pilawoos' }).expect(403);
    const a = (await api().post('/market/competitors').set(as(owner, tenantId)).send({ name: 'Kottu Corner', area: 'Kollupitiya', cuisine: 'Sri Lankan' }).expect(201)).body;
    await api().post('/market/competitors').set(as(owner, tenantId)).send({ name: 'Kottu Corner' }).expect(409);
    const b = (await api().post('/market/competitors').set(as(owner, tenantId)).send({ name: 'Rice Bowl' }).expect(201)).body;
    const c = (await api().post('/market/competitors').set(as(owner, tenantId)).send({ name: 'Street Eats' }).expect(201)).body;

    const today = new Date().toISOString().slice(0, 10);
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10);
    const add = (body: object) => api().post('/market/prices').set(as(owner, tenantId)).send(body);
    await add({ competitorId: a.id, itemName: 'Chicken kottu', productId: kottu, priceMinor: 100000, observedOn: '2099-01-01', source: 'MENU' }).expect(400);
    await add({ competitorId: a.id, itemName: 'Chicken kottu', productId: kottu, priceMinor: 100000, observedOn: today, source: 'SPY' }).expect(400);
    await add({ competitorId: a.id, itemName: 'Chicken kottu', productId: kottu, priceMinor: 0, observedOn: today, source: 'MENU' }).expect(400);
    await add({ competitorId: a.id, itemName: 'Chicken kottu', productId: 'nope', priceMinor: 100000, observedOn: today, source: 'MENU' }).expect(400);
    // An older price from the same place is replaced by the newer one in the comparison.
    await add({ competitorId: a.id, itemName: 'Chicken kottu', productId: kottu, priceMinor: 90000, observedOn: old, source: 'MENU' }).expect(201);
    await add({ competitorId: a.id, itemName: 'Chicken kottu', productId: kottu, priceMinor: 100000, observedOn: today, source: 'WEBSITE', sourceNote: 'kottucorner.lk/menu' }).expect(201);
    await add({ competitorId: b.id, itemName: 'Kottu', productId: kottu, priceMinor: 110000, observedOn: today, source: 'DELIVERY_APP' }).expect(201);
    await add({ competitorId: c.id, itemName: 'Kottu roti', productId: kottu, priceMinor: 130000, observedOn: today, source: 'VISIT' }).expect(201);
    await add({ competitorId: b.id, itemName: 'Egg rice', productId: rice, priceMinor: 95000, observedOn: old, source: 'MENU' }).expect(201);
    const loose = (await add({ competitorId: c.id, itemName: 'Hoppers', priceMinor: 20000, observedOn: today, source: 'VISIT' }).expect(201)).body;

    await api().get('/market/comparison').set(as(cashier, tenantId)).expect(403); // a report: cashiers do not see reports
    const cmp = (await api().get('/market/comparison').set(as(owner, tenantId)).expect(200)).body;
    expect(cmp).toMatchObject({ basis: 'PUBLIC_DATA_ENTERED', competitors: 3, unlinkedPrices: 1, summary: { compared: 2, above: 1, inLine: 0, below: 1 } });
    expect(cmp.note).toContain('public prices you entered');
    expect(cmp.note).toContain('does not collect or hold');
    const k = cmp.items.find((i: { productId: string }) => i.productId === kottu);
    // Ours: the cheapest size, 1200.00; theirs 1000, 1100, 1300: median 1100, so 9.09% above.
    expect(k).toMatchObject({ ourPriceMinor: 120000, fromSizes: true, lowMinor: 100000, medianMinor: 110000, highMinor: 130000, diffBp: 909, position: 'ABOVE', allStale: false });
    expect(k.competitors).toHaveLength(3);
    expect(k.competitors.find((x: { competitor: string }) => x.competitor === 'Kottu Corner')).toMatchObject({ priceMinor: 100000, source: 'WEBSITE', stale: false });
    const r = cmp.items.find((i: { productId: string }) => i.productId === rice);
    expect(r).toMatchObject({ ourPriceMinor: 90000, medianMinor: 95000, diffBp: -526, position: 'BELOW', allStale: true });

    // Switching a restaurant off leaves it out; a wrong entry can be removed.
    await api().put(`/market/competitors/${c.id}`).set(as(owner, tenantId)).send({ name: 'Street Eats', active: false }).expect(200);
    expect((await api().get('/market/comparison').set(as(owner, tenantId)).expect(200)).body.items.find((i: { productId: string }) => i.productId === kottu)).toMatchObject({ medianMinor: 105000, highMinor: 110000 });
    await api().delete(`/market/prices/${loose.id}`).set(as(cashier, tenantId)).expect(403);
    await api().delete(`/market/prices/${loose.id}`).set(as(owner, tenantId)).expect(200);
    expect((await api().get('/market/competitors').set(as(owner, tenantId)).expect(200)).body.find((x: { name: string }) => x.name === 'Kottu Corner')).toMatchObject({ prices: 2, lastSeen: today, area: 'Kollupitiya' });

    // Another restaurant sees none of it.
    await api().get('/market/competitors').set(as(rival, rivalTenant)).expect(403);
    await grant(rivalTenant, rival);
    expect((await api().get('/market/competitors').set(as(rival, rivalTenant)).expect(200)).body).toEqual([]);
    await api().put(`/market/competitors/${a.id}`).set(as(rival, rivalTenant)).send({ name: 'Taken' }).expect(404);
    await api().delete(`/market/prices/${loose.id}`).set(as(rival, rivalTenant)).expect(404);
    await api().post('/market/prices').set(as(rival, rivalTenant)).send({ competitorId: a.id, itemName: 'x', priceMinor: 1, observedOn: today, source: 'MENU' }).expect(404);
    expect(app.get(MarketInsightService)).toBeTruthy();
  });
});

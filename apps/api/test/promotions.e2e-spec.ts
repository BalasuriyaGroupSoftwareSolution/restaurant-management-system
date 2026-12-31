/**
 * Promotions, stage 5: create, check, approve, preview, pause, end and
 * archive promotions in the back office, with permissions, the audit log and
 * tenant isolation, against a real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { PromotionsModule } from '../src/promotions/promotions.module.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Promotions (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let manager: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let rivalTenantId: string;
  let branchId: string;
  let rivalProduct: string;
  const product: Record<string, string> = {};
  const category: Record<string, string> = {};

  const api = () => request(app.getHttpServer());

  const base = {
    description: null,
    priority: 0,
    stacking: 'COMBINE',
    branchIds: [] as string[],
    startsOn: null,
    endsOn: null,
    startTime: null,
    endTime: null,
    days: [] as number[],
    minOrderMinor: null,
    customerIds: [] as string[],
    segments: [] as string[],
    firstPurchaseOnly: false,
    loyaltyMembersOnly: false,
    couponCode: null,
    maxRedemptions: null,
    maxPerCustomer: null,
    budgetMinor: null,
  };
  const freeSoup = () => ({
    ...base,
    name: 'Free soup with 2 fried rice',
    type: 'FREE_PRODUCT',
    reward: { kind: 'BUY_GET', buy: [{ productId: product.rice }], buyQuantity: 2, get: [{ productId: product.soup }], getQuantity: 1, percentBp: 10000, addAutomatically: true },
  });

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, PromotionsModule]);
    owner = await makeUser(app, 'promo-owner@example.com');
    manager = await makeUser(app, 'promo-manager@example.com');
    cashier = await makeUser(app, 'promo-cashier@example.com');
    rival = await makeUser(app, 'promo-rival@example.com');
    const t = await setUpTenant(app, owner, 'Promo Cafe', 'PC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    const r = await setUpTenant(app, rival, 'Rival Promo Cafe', 'RP1');
    rivalTenantId = r.tenantId;
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Mala', role: 'MANAGER', userEmail: manager.email }).expect(201);
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    for (const name of ['Rice', 'Soups', 'Drinks']) {
      category[name] = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name, sortOrder: 0 }).expect(201)).body.id;
    }
    const item = { taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE' };
    product.rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ ...item, categoryId: category.Rice, name: 'Chicken Fried Rice', priceMinor: 135000 }).expect(201)).body.id;
    product.soup = (await api().post('/menu/products').set(as(owner, tenantId)).send({ ...item, categoryId: category.Soups, name: 'Vegetable Soup', priceMinor: 60000 }).expect(201)).body.id;
    product.tea = (await api().post('/menu/products').set(as(owner, tenantId)).send({ ...item, categoryId: category.Drinks, name: 'Tea', priceMinor: 25000 }).expect(201)).body.id;
    const rivalCat = (await api().post('/menu/categories').set(as(rival, rivalTenantId)).send({ name: 'X', sortOrder: 0 }).expect(201)).body.id;
    rivalProduct = (await api().post('/menu/products').set(as(rival, rivalTenantId)).send({ ...item, categoryId: rivalCat, name: 'Rival rice', priceMinor: 100 }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  let soupId: string;

  it('creates a promotion as a draft, version 1', async () => {
    const res = await api().post('/promotions').set(as(manager, tenantId)).send(freeSoup()).expect(201);
    expect(res.body).toMatchObject({ name: 'Free soup with 2 fried rice', status: 'DRAFT', state: 'DRAFT', version: 1, type: 'FREE_PRODUCT' });
    expect(res.body.reward).toEqual({
      kind: 'BUY_GET',
      buy: [{ productId: product.rice }],
      buyQuantity: 2,
      get: [{ productId: product.soup }],
      getQuantity: 1,
      percentBp: 10000,
      priceMinor: null,
      addAutomatically: true,
      maxPerOrder: null,
    });
    soupId = res.body.id;
  });

  it('refuses rules that make no sense, items from another restaurant, and a coupon code used twice', async () => {
    const bad = await api()
      .post('/promotions')
      .set(as(manager, tenantId))
      .send({ ...base, name: 'Bad', type: 'PERCENTAGE', startsOn: '2026-12-10', endsOn: '2026-12-01', reward: { kind: 'DISCOUNT', scope: 'ITEMS', targets: [], percentBp: 20000 } })
      .expect(400);
    expect(bad.body.message).toEqual(expect.arrayContaining(['The end date is before the start date', 'Discounted items: choose at least one product or category']));
    await api()
      .post('/promotions')
      .set(as(manager, tenantId))
      .send({ ...base, name: 'Theirs', type: 'PRODUCT', reward: { kind: 'DISCOUNT', scope: 'ITEMS', targets: [{ productId: rivalProduct }], percentBp: 1000 } })
      .expect(400);
    const coupon = { ...base, name: 'Xmas', type: 'COUPON', couponCode: 'xmas10', reward: { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000 } };
    const first = await api().post('/promotions').set(as(manager, tenantId)).send(coupon).expect(201);
    expect(first.body.couponCode).toBe('XMAS10');
    const dup = await api().post('/promotions').set(as(manager, tenantId)).send({ ...coupon, name: 'Xmas again' }).expect(409);
    expect(dup.body.message).toContain('Xmas');
    // The other restaurant may use the same code.
    await api().post('/promotions').set(as(rival, rivalTenantId)).send(coupon).expect(201);
  });

  it('shows how it works on a sample order before it is switched on, with tax from the tax engine', async () => {
    const res = await api()
      .post('/promotions/preview')
      .set(as(manager, tenantId))
      .send({ promotion: freeSoup(), lines: [{ productId: product.rice, quantity: 2 }], branchId, at: '2026-12-11T07:00:00Z' })
      .expect(201);
    // The till would add the soup itself and make it free.
    expect(res.body.lines).toEqual([
      expect.objectContaining({ name: 'Chicken Fried Rice', quantity: 2, free: false, discountMinor: 0, totalMinor: 270000 }),
      expect.objectContaining({ name: 'Vegetable Soup', quantity: 1, free: true, grossMinor: 60000, discountMinor: 60000, totalMinor: 0 }),
    ]);
    expect(res.body.totals).toEqual({ grossMinor: 330000, discountMinor: 60000, taxMinor: Math.floor((270000 * 18 * 2 + 118) / 236), totalMinor: 270000 });
    expect(res.body.applied[0]).toMatchObject({ name: 'Free soup with 2 fried rice', freeUnits: 1, discountMinor: 60000 });
    expect(res.body.moment).toMatchObject({ date: '2026-12-11', time: '12:30', branchId });
    // One rice: nothing free, and it says why.
    const one = await api().post('/promotions/preview').set(as(manager, tenantId)).send({ promotion: freeSoup(), lines: [{ productId: product.rice, quantity: 1 }] }).expect(201);
    expect(one.body.skipped).toEqual([expect.objectContaining({ reason: 'ITEMS_MISSING' })]);
  });

  it('goes draft -> waiting for approval -> active, keeping the approved version', async () => {
    await api().post(`/promotions/${soupId}/approve`).set(as(owner, tenantId)).expect(409); // not sent for approval yet
    expect((await api().post(`/promotions/${soupId}/submit`).set(as(manager, tenantId)).expect(201)).body.status).toBe('PENDING_APPROVAL');
    expect((await api().post(`/promotions/${soupId}/approve`).set(as(owner, tenantId)).expect(201)).body).toMatchObject({ status: 'ACTIVE', state: 'ACTIVE' });
    const view = await api().get(`/promotions/${soupId}`).set(as(manager, tenantId)).expect(200);
    expect(view.body.revisions).toEqual([expect.objectContaining({ version: 1 })]);
    expect(view.body.names).toMatchObject({ products: { [product.rice]: 'Chicken Fried Rice', [product.soup]: 'Vegetable Soup' } });
    expect(view.body.history.map((h: { action: string }) => h.action)).toEqual(['promotion.approved', 'promotion.submitted', 'promotion.created']);
  });

  it('a change makes a new version and takes it off the tills until approved again', async () => {
    const res = await api()
      .put(`/promotions/${soupId}`)
      .set(as(manager, tenantId))
      .send({ ...freeSoup(), endsOn: '2099-12-31' })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'DRAFT', version: 2, endsOn: '2099-12-31' });
    const view = await api().get(`/promotions/${soupId}`).set(as(manager, tenantId)).expect(200);
    expect(view.body.history[0]).toMatchObject({ action: 'promotion.updated', detail: { fields: ['endsOn'], version: 2, previousStatus: 'ACTIVE' } });
    await api().post(`/promotions/${soupId}/submit`).set(as(manager, tenantId)).expect(201);
    await api().post(`/promotions/${soupId}/reject`).set(as(owner, tenantId)).send({ reason: 'Run it to January' }).expect(201);
    await api().post(`/promotions/${soupId}/submit`).set(as(manager, tenantId)).expect(201);
    await api().post(`/promotions/${soupId}/approve`).set(as(owner, tenantId)).expect(201);
    const again = await api().get(`/promotions/${soupId}`).set(as(manager, tenantId)).expect(200);
    expect(again.body.revisions.map((r: { version: number }) => r.version)).toEqual([2, 1]);
  });

  it('pauses, resumes, ends and archives, and lists by status', async () => {
    await api().post(`/promotions/${soupId}/archive`).set(as(manager, tenantId)).expect(409); // still running
    expect((await api().post(`/promotions/${soupId}/pause`).set(as(manager, tenantId)).expect(201)).body.status).toBe('PAUSED');
    expect((await api().post(`/promotions/${soupId}/resume`).set(as(owner, tenantId)).expect(201)).body.status).toBe('ACTIVE');
    const active = await api().get('/promotions').query({ status: 'ACTIVE' }).set(as(manager, tenantId)).expect(200);
    expect(active.body.items.map((p: { id: string }) => p.id)).toEqual([soupId]);
    expect(active.body.items[0].usage).toEqual({ redemptions: 0, discountMinor: 0 });
    const summary = await api().get('/promotions/summary').set(as(manager, tenantId)).expect(200);
    expect(summary.body).toMatchObject({ total: 2, active: 1, drafts: 1, pendingApproval: 0 });
    await api().post(`/promotions/${soupId}/end`).set(as(manager, tenantId)).expect(201);
    await api().put(`/promotions/${soupId}`).set(as(manager, tenantId)).send(freeSoup()).expect(409);
    await api().post(`/promotions/${soupId}/archive`).set(as(manager, tenantId)).expect(201);
    expect((await api().get('/promotions').set(as(manager, tenantId)).expect(200)).body.items.map((p: { id: string }) => p.id)).not.toContain(soupId);
    expect((await api().get('/promotions').query({ status: 'ARCHIVED' }).set(as(manager, tenantId)).expect(200)).body.items.map((p: { id: string }) => p.id)).toEqual([soupId]);
  });

  it('cashiers cannot see or change promotions; only approvers can switch them on', async () => {
    await api().get('/promotions').set(as(cashier, tenantId)).expect(403);
    await api().post('/promotions').set(as(cashier, tenantId)).send(freeSoup()).expect(403);
    expect((await api().get('/promotions/access').set(as(manager, tenantId)).expect(200)).body).toEqual({ canApprove: true });
    // The owner takes approval away from managers: a manager can then only send for approval.
    await api().put('/role-permissions/MANAGER').set(as(owner, tenantId)).send({ permissions: ['promotion.manage', 'order.take'], maxDiscountPercent: 10 }).expect(200);
    const draft = await api().post('/promotions').set(as(manager, tenantId)).send({ ...freeSoup(), name: 'Second soup' }).expect(201);
    await api().post(`/promotions/${draft.body.id}/submit`).set(as(manager, tenantId)).expect(201);
    await api().post(`/promotions/${draft.body.id}/approve`).set(as(manager, tenantId)).expect(403);
    expect((await api().get('/promotions/access').set(as(manager, tenantId)).expect(200)).body).toEqual({ canApprove: false });
    await api().post(`/promotions/${draft.body.id}/approve`).set(as(owner, tenantId)).expect(201);
  });

  it('keeps each restaurant to its own promotions', async () => {
    await api().get(`/promotions/${soupId}`).set(as(rival, rivalTenantId)).expect(404);
    await api().post(`/promotions/${soupId}/pause`).set(as(rival, rivalTenantId)).expect(404);
    const theirs = await api().get('/promotions').set(as(rival, rivalTenantId)).expect(200);
    expect(theirs.body.items.map((p: { name: string }) => p.name)).toEqual(['Xmas']);
  });
});

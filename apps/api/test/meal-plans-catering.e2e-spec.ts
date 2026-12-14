/**
 * Phase 7: meal plans (sell, use, put right, limits) and catering
 * (quote to completed, deposits, what may change when). Real PostgreSQL.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { AuditModule } from '../src/audit/audit.module.js';
import { MealPlansModule } from '../src/meal-plans/meal-plans.module.js';
import { CateringModule } from '../src/catering/catering.module.js';
import { EntitlementsService } from '../src/entitlements/entitlements.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { addBranch, as, createTestApp, makeUser, runE2e, setUpTenant } from './e2e-helpers.js';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const d = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

runE2e('Meal plans and catering (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let rival: UserEntity;
  let tenantId: string;
  let branchId: string;
  let second: string;
  let rivalTenant: string;
  const api = () => request(app.getHttpServer());
  const grant = (t: string, by: UserEntity, key: string, status = 'ACTIVE') => app.get(EntitlementsService).changeTenantFeature(by.id, t, key, { status: status as 'ACTIVE', source: 'GRANT', note: 'e2e' });

  beforeAll(async () => {
    app = await createTestApp([TenancyModule, AuditModule, MealPlansModule, CateringModule]);
    owner = await makeUser(app, 'mp-owner@example.com');
    cashier = await makeUser(app, 'mp-cashier@example.com');
    rival = await makeUser(app, 'mp-rival@example.com');
    const t = await setUpTenant(app, owner, 'Lunch Box', 'LB1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    second = await addBranch(app, owner, t, 'LB2');
    rivalTenant = (await setUpTenant(app, rival, 'Rival Box', 'RB1')).tenantId;
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('meal plans: sell, use at any branch, put a mistake right, never past the limit', async () => {
    await api().get('/meal-plans').set(as(owner, tenantId)).expect(403);
    await grant(tenantId, owner, 'meal_plans.basic');
    await api().post('/meal-plans').set(as(cashier, tenantId)).send({ name: 'Lunch 3', meals: 3, validDays: 7, priceMinor: 300000 }).expect(403);
    const plan = (await api().post('/meal-plans').set(as(owner, tenantId)).send({ name: 'Lunch 3', meals: 3, validDays: 7, priceMinor: 300000 }).expect(201)).body;
    await api().post('/meal-plans').set(as(owner, tenantId)).send({ name: 'Lunch 3', meals: 5, validDays: 7, priceMinor: 1 }).expect(409);

    const sub = (await api().post(`/branches/${branchId}/meal-plan-subscriptions`).set(as(cashier, tenantId)).send({ planId: plan.id, customerName: 'Saman', customerPhone: '077 123 4567', paidMinor: 300000, paymentMethod: 'CASH' }).expect(201)).body;
    expect(sub).toMatchObject({ number: 'MP-00001', mealsTotal: 3, mealsLeft: 3, startsOn: today, endsOn: d(6), state: 'ACTIVE' });
    await api().post(`/branches/${branchId}/meal-plan-subscriptions`).set(as(cashier, tenantId)).send({ planId: plan.id, customerName: 'Late', customerPhone: '0771234567', paidMinor: 0, paymentMethod: 'CASH', startsOn: d(-1) }).expect(400);

    const use = (n: number, b = branchId) => api().post(`/meal-plan-subscriptions/${sub.id}/use`).set(as(cashier, tenantId)).send({ branchId: b, meals: n });
    expect((await use(2).expect(201)).body).toMatchObject({ mealsUsed: 2, mealsLeft: 1 });
    expect((await use(2).expect(409)).body.message).toBe('Only 1 meals left');
    await use(1, second).expect(201);
    expect((await use(1).expect(409)).body.message).toBe('All meals on this plan are used');

    // Found by phone from anywhere.
    const found = (await api().get(`/branches/${second}/meal-plan-subscriptions?q=0771234567`).set(as(cashier, tenantId)).expect(200)).body;
    expect(found).toEqual([expect.objectContaining({ number: 'MP-00001', state: 'USED_UP' })]);

    const uses = (await api().get(`/meal-plan-subscriptions/${sub.id}/uses`).set(as(cashier, tenantId)).expect(200)).body;
    expect(uses.map((u: { meals: number; branchCode: string }) => `${u.meals}@${u.branchCode}`)).toEqual(['2@LB1', '1@LB2']);
    await api().post(`/meal-plan-uses/${uses[0].id}/reverse`).set(as(cashier, tenantId)).send({ reason: 'Wrong card' }).expect(403);
    await api().post(`/meal-plan-uses/${uses[0].id}/reverse`).set(as(owner, tenantId)).send({ reason: 'Wrong card' }).expect(201);
    await api().post(`/meal-plan-uses/${uses[0].id}/reverse`).set(as(owner, tenantId)).send({ reason: 'Again' }).expect(409);
    expect((await use(1).expect(201)).body).toMatchObject({ mealsUsed: 2, mealsLeft: 1 });
    const after = (await api().get(`/meal-plan-subscriptions/${sub.id}/uses`).set(as(owner, tenantId)).expect(200)).body;
    expect(after).toHaveLength(4);
    expect(after[0]).toMatchObject({ reversed: true });

    await api().post(`/meal-plan-subscriptions/${sub.id}/cancel`).set(as(owner, tenantId)).send({ reason: 'Refunded the last meal' }).expect(201);
    expect((await use(1).expect(409)).body.message).toBe('This plan was cancelled');

    await grant(rivalTenant, rival, 'meal_plans.basic');
    await api().post(`/meal-plan-subscriptions/${sub.id}/use`).set(as(rival, rivalTenant)).send({ branchId, meals: 1 }).expect(404);
  });

  it('catering: quote, confirm, deposits, only paid orders complete', async () => {
    await grant(tenantId, owner, 'catering.basic');
    const body = { customerName: 'ABC Ltd', customerPhone: '0112345678', eventDate: d(10), eventTime: '12:30', guests: 80, venue: 'Hall 2, Colombo 3', lines: [{ description: 'Rice and curry buffet', quantity: 80, unitPriceMinor: 150000 }, { description: 'Delivery and setup', quantity: 1, unitPriceMinor: 500000 }] };
    const q = (await api().post(`/branches/${branchId}/catering`).set(as(cashier, tenantId)).send(body).expect(201)).body;
    expect(q).toMatchObject({ number: 'CT-00001', status: 'QUOTE', totalMinor: 80 * 150000 + 500000, balanceMinor: 12500000, next: ['CONFIRMED', 'CANCELLED'] });

    // Lines may change while it is a quote.
    const cheaper = { ...body, lines: [{ ...body.lines[0], unitPriceMinor: 140000 }, body.lines[1]] };
    expect((await api().put(`/catering/${q.id}`).set(as(cashier, tenantId)).send(cheaper).expect(200)).body.totalMinor).toBe(11700000);
    await api().post(`/catering/${q.id}/status`).set(as(cashier, tenantId)).send({ status: 'COMPLETED' }).expect(409);
    await api().post(`/catering/${q.id}/status`).set(as(cashier, tenantId)).send({ status: 'CONFIRMED' }).expect(200);
    await api().put(`/catering/${q.id}`).set(as(cashier, tenantId)).send(body).expect(409);
    expect((await api().put(`/catering/${q.id}`).set(as(cashier, tenantId)).send({ ...cheaper, guests: 85 }).expect(200)).body.guests).toBe(85);

    await api().post(`/catering/${q.id}/payments`).set(as(cashier, tenantId)).send({ amountMinor: 5000000, method: 'BANK', reference: 'DEP-1' }).expect(200);
    await api().post(`/catering/${q.id}/payments`).set(as(cashier, tenantId)).send({ amountMinor: 7000000, method: 'CASH' }).expect(409);
    for (const s of ['PREPARING', 'DELIVERED']) await api().post(`/catering/${q.id}/status`).set(as(cashier, tenantId)).send({ status: s }).expect(200);
    expect((await api().post(`/catering/${q.id}/status`).set(as(cashier, tenantId)).send({ status: 'COMPLETED' }).expect(409)).body.message).toBe('There is still 67000.00 to pay');
    await api().post(`/catering/${q.id}/payments`).set(as(cashier, tenantId)).send({ amountMinor: 6700000, method: 'CARD' }).expect(200);
    const done = (await api().post(`/catering/${q.id}/status`).set(as(cashier, tenantId)).send({ status: 'COMPLETED' }).expect(200)).body;
    expect(done).toMatchObject({ status: 'COMPLETED', paidMinor: 11700000, balanceMinor: 0, payments: [expect.objectContaining({ reference: 'DEP-1' }), expect.objectContaining({ method: 'CARD' })] });

    const other = (await api().post(`/branches/${branchId}/catering`).set(as(cashier, tenantId)).send({ ...body, eventDate: d(12) }).expect(201)).body;
    await api().post(`/catering/${other.id}/status`).set(as(cashier, tenantId)).send({ status: 'CANCELLED' }).expect(400);
    await api().post(`/catering/${other.id}/status`).set(as(cashier, tenantId)).send({ status: 'CANCELLED', reason: 'Event moved' }).expect(200);

    const list = (await api().get(`/branches/${branchId}/catering?from=${today}&to=${d(30)}`).set(as(owner, tenantId)).expect(200)).body;
    expect(list.orders).toHaveLength(2);
    expect(list.summary).toMatchObject({ quotes: 0, confirmed: 1, guests: 85, valueMinor: 11700000, balanceMinor: 0 });
    await grant(rivalTenant, rival, 'catering.basic');
    await api().post(`/catering/${q.id}/payments`).set(as(rival, rivalTenant)).send({ amountMinor: 1, method: 'CASH' }).expect(404);
  });
});

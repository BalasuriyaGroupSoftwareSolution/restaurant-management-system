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
import { MealPlansService } from '../src/meal-plans/meal-plans.service.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { BackOfficeModule } from '../src/back-office/back-office.module.js';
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
    app = await createTestApp([TenancyModule, AuditModule, CatalogModule, BackOfficeModule, MealPlansModule, CateringModule]);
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

  it('meal plans renew by themselves, wait for payment, and stop when switched off', async () => {
    const plan = (await api().post('/meal-plans').set(as(owner, tenantId)).send({ name: 'Week 5', meals: 5, validDays: 7, priceMinor: 450000 }).expect(201)).body;
    const sell = (name: string, phone: string, startsOn?: string) => api().post(`/branches/${branchId}/meal-plan-subscriptions`).set(as(cashier, tenantId)).send({ planId: plan.id, customerName: name, customerPhone: phone, paidMinor: 450000, paymentMethod: 'CARD', autoRenew: true, startsOn }).expect(201);
    const ending = (await sell('Nimal', '0779000001')).body; // ends in 6 days
    const fresh = (await sell('Later', '0779000002', d(10))).body; // far from ending
    expect(ending).toMatchObject({ autoRenew: true, state: 'ACTIVE' });
    const svc = app.get(MealPlansService);
    // Nothing is due yet.
    expect(await svc.renewDue()).toEqual({ renewed: 0, skipped: 0 });
    // Using all the meals makes it due at once.
    await api().post(`/meal-plan-subscriptions/${ending.id}/use`).set(as(cashier, tenantId)).send({ branchId, meals: 5 }).expect(201);
    expect(await svc.renewDue()).toEqual({ renewed: 1, skipped: 0 });
    expect(await svc.renewDue()).toEqual({ renewed: 0, skipped: 0 }); // once only
    const mine = (await api().get(`/branches/${branchId}/meal-plan-subscriptions?q=0779000001`).set(as(cashier, tenantId)).expect(200)).body;
    const renewal = mine.find((x: { renewalOf: string | null }) => x.renewalOf === ending.id);
    expect(renewal).toMatchObject({ state: 'AWAITING_PAYMENT', dueMinor: 450000, paidMinor: 0, mealsTotal: 5, autoRenew: true, startsOn: today, endsOn: d(6) });
    expect((await api().post(`/meal-plan-subscriptions/${renewal.id}/use`).set(as(cashier, tenantId)).send({ branchId, meals: 1 }).expect(409)).body.message).toBe('This renewal is not paid yet');
    const paid = (await api().post(`/meal-plan-subscriptions/${renewal.id}/pay`).set(as(cashier, tenantId)).send({ paidMinor: 450000, paymentMethod: 'CASH' }).expect(200)).body;
    expect(paid).toMatchObject({ state: 'ACTIVE', paidMinor: 450000, dueMinor: 0 });
    await api().post(`/meal-plan-subscriptions/${renewal.id}/pay`).set(as(cashier, tenantId)).send({ paidMinor: 1, paymentMethod: 'CASH' }).expect(409);
    await api().post(`/meal-plan-subscriptions/${renewal.id}/use`).set(as(cashier, tenantId)).send({ branchId, meals: 1 }).expect(201);

    // A plan that ends within 3 days renews from the day after it ends; switching off cancels a waiting renewal.
    const ends = (await sell('Kumari', '0779000003', d(1))).body; // ends d(7)
    // Nimal's paid renewal (ends in 6 days) is due by then too.
    expect(await svc.renewDue(new Date(Date.now() + 5 * 86_400_000))).toMatchObject({ renewed: 2 });
    const k = (await api().get(`/branches/${branchId}/meal-plan-subscriptions?q=0779000003`).set(as(owner, tenantId)).expect(200)).body;
    expect(k.find((x: { renewalOf: string | null }) => x.renewalOf === ends.id)).toMatchObject({ startsOn: d(8), endsOn: d(14), state: 'AWAITING_PAYMENT' });
    await api().post(`/meal-plan-subscriptions/${ends.id}/auto-renew`).set(as(cashier, tenantId)).send({ autoRenew: false }).expect(200);
    const k2 = (await api().get(`/branches/${branchId}/meal-plan-subscriptions?q=0779000003`).set(as(owner, tenantId)).expect(200)).body;
    expect(k2.find((x: { renewalOf: string | null }) => x.renewalOf === ends.id)).toMatchObject({ state: 'CANCELLED' });
    expect(k2.find((x: { id: string }) => x.id === ends.id)).toMatchObject({ autoRenew: false });

    // A plan no longer sold is not renewed.
    await api().put(`/meal-plans/${plan.id}`).set(as(owner, tenantId)).send({ name: 'Week 5', meals: 5, validDays: 7, priceMinor: 450000, active: false }).expect(200);
    expect(await svc.renewDue(new Date(Date.now() + 20 * 86_400_000))).toMatchObject({ renewed: 0 });
    expect(fresh.autoRenew).toBe(true);
    await api().post(`/meal-plan-subscriptions/${ending.id}/auto-renew`).set(as(rival, rivalTenant)).send({ autoRenew: false }).expect(404);
  });

  it('catering packages per guest, and what an event costs to make', async () => {
    const cat = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Buffet', sortOrder: 0 }).expect(201)).body.id;
    const product = (name: string) => api().post('/menu/products').set(as(owner, tenantId)).send({ categoryId: cat, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', name, priceMinor: 100000 }).expect(201).then((r) => r.body.id as string);
    const rice = await product('Yellow rice');
    const curry = await product('Chicken curry');
    const item = (name: string, unitCode: string, unitCostMinor: number) => api().post('/stock-items').set(as(owner, tenantId)).send({ name, unitCode, unitCostMinor }).expect(201).then((r) => r.body.id as string);
    const riceKg = await item('Rice', 'KG', 30000);
    const chicken = await item('Chicken', 'KG', 150000);
    await api().put(`/menu/products/${rice}/recipe`).set(as(owner, tenantId)).send({ lines: [{ stockItemId: riceKg, quantity: 0.1 }] }).expect(200); // 30.00 a plate
    await api().put(`/menu/products/${curry}/recipe`).set(as(owner, tenantId)).send({ lines: [{ stockItemId: chicken, quantity: 0.2 }] }).expect(200); // 300.00 a plate
    await api().post(`/branches/${branchId}/stock-movements`).set(as(owner, tenantId)).send({ stockItemId: chicken, type: 'RECEIVE', quantity: 5 }).expect(201);

    await api().post('/catering-packages').set(as(cashier, tenantId)).send({ name: 'Buffet A', pricePerGuestMinor: 150000, minGuests: 20, items: [{ productId: rice, description: 'Yellow rice', quantity: 1 }] }).expect(403);
    const pkg = (
      await api()
        .post('/catering-packages')
        .set(as(owner, tenantId))
        .send({ name: 'Buffet A', pricePerGuestMinor: 150000, minGuests: 20, items: [{ productId: rice, description: 'Yellow rice', quantity: 1 }, { productId: curry, description: 'Chicken curry', quantity: 1 }, { productId: null, description: 'Papadam', quantity: 2 }] })
        .expect(201)
    ).body;
    await api().post('/catering-packages').set(as(owner, tenantId)).send({ name: 'Buffet A', pricePerGuestMinor: 1, minGuests: 1, items: [{ productId: null, description: 'x', quantity: 1 }] }).expect(409);
    expect((await api().get('/catering-packages').set(as(cashier, tenantId)).expect(200)).body).toHaveLength(1);

    const order = (guests: number) => ({ customerName: 'Wedding', customerPhone: '0771111111', eventDate: d(30), guests, lines: [{ description: 'Buffet A per guest', quantity: guests, unitPriceMinor: 150000, packageId: pkg.id }, { description: 'Extra curry', quantity: 10, unitPriceMinor: 100000, productId: curry }, { description: 'Delivery', quantity: 1, unitPriceMinor: 500000 }] });
    expect((await api().post(`/branches/${branchId}/catering`).set(as(cashier, tenantId)).send(order(10)).expect(400)).body.message).toBe('Buffet A is for at least 20 guests');
    const o = (await api().post(`/branches/${branchId}/catering`).set(as(cashier, tenantId)).send(order(30)).expect(201)).body;
    expect(o.totalMinor).toBe(30 * 150000 + 10 * 100000 + 500000);
    // The package changing later does not change the order.
    await api().put(`/catering-packages/${pkg.id}`).set(as(owner, tenantId)).send({ name: 'Buffet A', pricePerGuestMinor: 150000, minGuests: 20, items: [{ productId: rice, description: 'Yellow rice', quantity: 2 }] }).expect(200);

    await api().get(`/catering/${o.id}/costing`).set(as(cashier, tenantId)).expect(403);
    const c = (await api().get(`/catering/${o.id}/costing`).set(as(owner, tenantId)).expect(200)).body;
    // Package: 30 x (30.00 + 300.00); extra curry 10 x 300.00; papadam and delivery not costed.
    expect(c).toMatchObject({ basis: 'ESTIMATE', foodCostMinor: 30 * 33000 + 10 * 30000, marginMinor: o.totalMinor - (30 * 33000 + 10 * 30000), costPerGuestMinor: Math.round((30 * 33000 + 10 * 30000) / 30) });
    expect(c.notCosted.sort()).toEqual(['Delivery', 'Papadam']);
    expect(c.lines.map((l: { complete: boolean }) => l.complete)).toEqual([false, true, false]);
    // Chicken: 40 plates x 0.2 kg = 8 kg, 5 kg in stock.
    expect(c.ingredients[0]).toMatchObject({ name: 'Chicken', neededMilli: 8000, onHandMilli: 5000, shortMilli: 3000, costMinor: 1200000 });
    expect(c.ingredients[1]).toMatchObject({ name: 'Rice', neededMilli: 3000, shortMilli: 3000 });
    await api().get(`/catering/${o.id}/costing`).set(as(rival, rivalTenant)).expect(404);
  });
});

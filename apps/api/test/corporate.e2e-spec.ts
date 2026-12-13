/**
 * Corporate benefits, stage 8: companies, agreements (rules reviewed before
 * they start), prepaid money, postpaid statements on amount used or face
 * value, monthly allowances with carry-over, employee import, permissions
 * and tenant isolation. Real PostgreSQL (it DROPS the schema of DB_NAME).
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type OrderVoucherUse, type PosOrder, type PosPayment, type SyncPushEvent } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { localMoment } from '@dineflow/promotion-core';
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
import { addDays, monthEnd } from '../src/corporate/corporate.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `corp-key-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const uuid = (n: number) => `01938a6e-0000-7000-8000-${String(900000000000 + n)}`;

runE2e('Corporate benefits (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let cashier: UserEntity;
  let accountant: UserEntity;
  let other: UserEntity;
  let tenantId: string;
  let tenant2: string;
  let branchId: string;
  let till: string;
  let rice: string;
  let company: string;
  const api = () => request(app.getHttpServer());
  const db = () => app.get(DataSource);
  const today = localMoment(new Date(), 'Asia/Colombo').date;
  const period = today.slice(0, 7);
  const nextPeriod = (() => {
    const [y, m] = period.split('-').map(Number) as [number, number];
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  })();

  const order = (n: number, vouchers: { code: string; amountMinor: number }[]): PosOrder => {
    const id = uuid(n);
    const at = new Date().toISOString();
    const payments: PosPayment[] = [];
    const uses: OrderVoucherUse[] = [];
    for (const [i, v] of vouchers.entries()) {
      const pid = `${id.slice(0, -3)}p${String(i).padStart(2, '0')}`;
      payments.push({ id: pid, method: 'VOUCHER', status: 'APPROVED', amountMinor: v.amountMinor, tenderedMinor: null, changeMinor: 0, reference: v.code, cardLast4: null, takenBy: 'staff0000001', takenAt: at, shiftId: 'shift-1', refundOf: null });
      uses.push({ code: v.code, kind: 'STORED_VALUE', paymentId: pid, amountMinor: v.amountMinor, mode: 'ONLINE', reservationKey: null, appliedAt: at, appliedBy: 'staff0000001', overrideBy: null, overrideReason: null });
    }
    const base: PosOrder = {
      id, receiptNo: `T1-${String(n).padStart(6, '0')}`, status: 'PAID', channel: 'TAKEAWAY', tableLabel: null, guests: null, customerName: null, customerPhone: null, deliveryAddress: null, note: null, orderDiscount: null,
      netMinor: 0, taxMinor: 0, totalMinor: 0, discountMinor: 0, taxBreakdown: [], packVersion: SRI_LANKA_PACK.version, businessDate: today, openedBy: 'staff0000001', openedAt: at, updatedAt: at, version: 3, voidReason: null, payments, paidAt: at, shiftId: null, kitchenTickets: [],
      lines: [{ id: `${id.slice(0, -2)}r1`, position: 1, productId: rice, variantId: null, name: 'Fried rice', variantName: null, modifiers: [], quantity: 1, unitPriceMinor: 135000, priceMode: 'INCLUSIVE', taxCategory: 'STANDARD', unitCode: 'PLATE', kitchenStation: null, note: null, lineDiscountMinor: 0, taxMinor: 0, totalMinor: 0, sentAt: null, voidedAt: null, voidReason: null }],
      promotions: null,
      vouchers: uses,
    };
    const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
    return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
  };
  const push = async (o: PosOrder) => {
    const events: SyncPushEvent[] = [{ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt }];
    const res = await api().post('/sync/push').set('Authorization', till).send({ events }).expect(200);
    expect(res.body.results[0]).toMatchObject({ status: 'APPLIED' });
  };
  const toChain = async (t: string) => {
    await db().query(`UPDATE subscription SET "planId" = (SELECT id FROM plan WHERE code = 'CHAIN') WHERE "tenantId" = $1`, [t]);
    app.get(EntitlementsService).forget();
  };
  const startAgreement = async (body: Record<string, unknown>) => {
    const a = (await api().post(`/corporate/accounts/${company}/agreements`).set(as(owner, tenantId)).send(body).expect(201)).body;
    await api().post(`/corporate/agreements/${a.id}/review-rules`).set(as(owner, tenantId)).send({}).expect(200);
    await api().post(`/corporate/agreements/${a.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
    return a.id as string;
  };
  const campaignFor = async (agreementId: string, purpose: 'CORPORATE' | 'EMPLOYEE', faceValueMinor: number) => {
    const c = (await api().post('/vouchers/campaigns').set(as(owner, tenantId)).send({ name: `Meals ${agreementId}`, kind: 'STORED_VALUE', purpose, agreementId, faceValueMinor, offlinePolicy: 'LIMITED' }).expect(201)).body;
    await api().post(`/vouchers/campaigns/${c.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(200);
    return c;
  };
  const summary = async (id: string) => (await api().get(`/corporate/agreements/${id}/summary`).set(as(owner, tenantId)).expect(200)).body;

  beforeAll(async () => {
    process.env.AWS_BUCKET_NAME ??= 'e2e-test-bucket';
    process.env.AWS_ENDPOINT ??= 'http://127.0.0.1:7030';
    process.env.AWS_FORCE_PATH_STYLE ??= 'true';
    process.env.AWS_REGION ??= 'us-east-1';
    process.env.AWS_ACCESS_KEY ??= 'e2e-access-key';
    process.env.AWS_SECRET_KEY ??= 'e2e-secret-key-16ch';
    app = await createTestApp([TenancyModule, CatalogModule, AuditModule, CustomersModule, PromotionsModule, LoyaltyModule, PlatformModule, EntitlementsModule, VouchersModule, CorporateModule, SyncModule]);
    owner = await makeUser(app, 'corp-owner@example.com');
    cashier = await makeUser(app, 'corp-cashier@example.com');
    accountant = await makeUser(app, 'corp-accountant@example.com');
    other = await makeUser(app, 'corp-other@example.com');
    const t = await setUpTenant(app, owner, 'Corporate Cafe', 'CC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    tenant2 = (await setUpTenant(app, other, 'Other Cafe', 'OC1')).tenantId;
    till = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Kamal', role: 'CASHIER', userEmail: cashier.email }).expect(201);
    await api().post('/staff').set(as(owner, tenantId)).send({ displayName: 'Dilani', role: 'ACCOUNTANT', userEmail: accountant.email }).expect(201);
    const category = (await api().post('/menu/categories').set(as(owner, tenantId)).send({ name: 'Mains', sortOrder: 0 }).expect(201)).body.id;
    rice = (await api().post('/menu/products').set(as(owner, tenantId)).send({ name: 'Fried rice', priceMinor: 135000, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE', unitCode: 'PLATE', categoryId: category }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('corporate accounts are an Enterprise feature', async () => {
    const res = await api().post('/corporate/accounts').set(as(owner, tenantId)).send({ name: 'Acme Lanka' }).expect(403);
    expect(res.body).toMatchObject({ code: 'FEATURE_NOT_ENABLED' });
    await toChain(tenantId);
  });

  it('owner adds a company; a cashier cannot; names are unique', async () => {
    await api().post('/corporate/accounts').set(as(cashier, tenantId)).send({ name: 'Acme Lanka' }).expect(403);
    company = (await api().post('/corporate/accounts').set(as(owner, tenantId)).send({ name: 'Acme Lanka', contactName: 'Ruwan', email: 'hr@acme.lk', tin: '114455667', creditLimitMinor: 50000000 }).expect(201)).body.id;
    await api().post('/corporate/accounts').set(as(owner, tenantId)).send({ name: 'Acme Lanka' }).expect(409);
    expect((await api().get('/corporate/accounts').set(as(owner, tenantId)).expect(200)).body).toEqual([expect.objectContaining({ id: company, agreements: 0 })]);
  });

  it('an agreement starts only after a person confirms its money rules; changing a rule needs a new review', async () => {
    const a = (await api().post(`/corporate/accounts/${company}/agreements`).set(as(owner, tenantId)).send({ name: 'Draft deal', model: 'POSTPAID' }).expect(201)).body;
    expect(a).toMatchObject({ status: 'DRAFT', billingBasis: 'REDEEMED_AMOUNT', unusedValuePolicy: 'KEEP_LIABILITY', paymentTermsDays: 30 });
    await api().post(`/corporate/agreements/${a.id}/status`).set(as(owner, tenantId)).send({ status: 'ACTIVE' }).expect(409);
    // The accountant opens the agreement and checks its money rules; a cashier cannot see it.
    await api().get(`/corporate/agreements/${a.id}`).set(as(cashier, tenantId)).expect(403);
    expect((await api().get(`/corporate/agreements/${a.id}`).set(as(accountant, tenantId)).expect(200)).body).toMatchObject({ id: a.id, rulesReviewed: false });
    await api().put(`/corporate/agreements/${a.id}`).set(as(accountant, tenantId)).send({ name: 'Renamed', model: 'POSTPAID' }).expect(403);
    await api().post(`/corporate/agreements/${a.id}/review-rules`).set(as(accountant, tenantId)).send({ accountingNote: 'Billed monthly, our accountant books it as a receivable' }).expect(200);
    const changed = (await api().put(`/corporate/agreements/${a.id}`).set(as(owner, tenantId)).send({ name: 'Draft deal', model: 'POSTPAID', paymentTermsDays: 14 }).expect(200)).body;
    expect(changed.rulesReviewedAt).toBeNull();
    await api().post(`/corporate/agreements/${a.id}/status`).set(as(owner, tenantId)).send({ status: 'ENDED' }).expect(200);
  });

  it('prepaid: money received is held for the company; uses draw it down; a statement takes it from prepaid money', async () => {
    const ag = await startAgreement({ name: 'Prepaid meals', model: 'PREPAID' });
    await api().post(`/corporate/agreements/${ag}/transactions`).set(as(owner, tenantId)).send({ type: 'DEPOSIT', amountMinor: 1000000, reference: 'BANK-778' }).expect(201);
    const c = await campaignFor(ag, 'CORPORATE', 200000);
    expect(c.funding).toBe('PREPAID');
    const v1 = (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({}).expect(201)).body;
    await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({}).expect(201);
    await push(order(1, [{ code: v1.code, amountMinor: 135000 }]));

    expect(await summary(ag)).toMatchObject({ prepaidReceivedMinor: 1000000, usedMinor: 135000, prepaidHeldMinor: 865000, unbilledMinor: 135000, outstandingVoucherValueMinor: 265000, issuedVoucherValueMinor: 400000, owedMinor: 0 });

    // Releasing unused value is only for agreements whose rules say so.
    await api().post(`/corporate/agreements/${ag}/transactions`).set(as(owner, tenantId)).send({ type: 'RELEASE', amountMinor: 1000, note: 'test' }).expect(409);

    const s = (await api().post(`/corporate/agreements/${ag}/settlements`).set(as(owner, tenantId)).send({ periodFrom: today, periodTo: today }).expect(201)).body;
    expect(s).toMatchObject({ status: 'DRAFT', redemptions: 1, redeemedMinor: 135000, billedMinor: 135000, prepaidAppliedMinor: 135000, dueMinor: 0 });
    expect(s.number).toMatch(/^CS-\d{4}-0001$/);
    await api().post(`/corporate/agreements/${ag}/settlements`).set(as(owner, tenantId)).send({ periodFrom: today, periodTo: today }).expect(409); // nothing left to bill
    const issued = (await api().post(`/corporate/settlements/${s.id}/issue`).set(as(owner, tenantId)).expect(200)).body;
    expect(issued.status).toBe('PAID'); // nothing to pay: all from prepaid money
    expect(await summary(ag)).toMatchObject({ unbilledMinor: 0, prepaidUnappliedMinor: 865000, prepaidHeldMinor: 865000 });
  });

  it('postpaid on face value: each voucher is billed once at its value; the accountant records the payment', async () => {
    const ag = await startAgreement({ name: 'Postpaid lunches', model: 'POSTPAID', billingBasis: 'FACE_VALUE', paymentTermsDays: 30 });
    const c = await campaignFor(ag, 'CORPORATE', 100000);
    expect(c.funding).toBe('POSTPAID');
    const v = (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({}).expect(201)).body;
    await push(order(10, [{ code: v.code, amountMinor: 30000 }]));
    await push(order(11, [{ code: v.code, amountMinor: 20000 }]));

    // The accountant may settle but not manage companies.
    await api().post('/corporate/accounts').set(as(accountant, tenantId)).send({ name: 'Beta' }).expect(403);
    const s = (await api().post(`/corporate/agreements/${ag}/settlements`).set(as(accountant, tenantId)).send({ periodFrom: today, periodTo: today }).expect(201)).body;
    expect(s).toMatchObject({ redemptions: 2, redeemedMinor: 50000, faceValueMinor: 100000, billedMinor: 100000, prepaidAppliedMinor: 0, dueMinor: 100000 });
    const detail = (await api().get(`/corporate/settlements/${s.id}`).set(as(accountant, tenantId)).expect(200)).body;
    expect(detail.lines.map((l: { billedMinor: number }) => l.billedMinor)).toEqual([100000, 0]);
    expect(detail.account).toMatchObject({ name: 'Acme Lanka', tin: '114455667' });

    const issued = (await api().post(`/corporate/settlements/${s.id}/issue`).set(as(accountant, tenantId)).expect(200)).body;
    expect(issued).toMatchObject({ status: 'ISSUED', dueOn: addDays(today, 30) });
    expect(await summary(ag)).toMatchObject({ owedMinor: 100000, billedMinor: 100000, paidMinor: 0 });
    await api().post(`/corporate/settlements/${s.id}/paid`).set(as(cashier, tenantId)).send({}).expect(403);
    await api().post(`/corporate/settlements/${s.id}/paid`).set(as(accountant, tenantId)).send({ reference: 'CHQ-1001' }).expect(200);
    expect(await summary(ag)).toMatchObject({ owedMinor: 0, paidMinor: 100000 });
    await api().post(`/corporate/settlements/${s.id}/void`).set(as(owner, tenantId)).send({ reason: 'Wrong' }).expect(409);

    const csv = await api().get(`/corporate/settlements/${s.id}/export.csv`).set(as(accountant, tenantId)).expect(200);
    expect(csv.text).toContain('Acme Lanka');
    expect(csv.text).toContain('To pay');
  });

  it('a voided statement frees its uses for the next one', async () => {
    const ag = await startAgreement({ name: 'Postpaid dinners', model: 'POSTPAID' });
    const c = await campaignFor(ag, 'CORPORATE', 100000);
    const v = (await api().post(`/vouchers/campaigns/${c.id}/issue`).set(as(owner, tenantId)).send({}).expect(201)).body;
    await push(order(20, [{ code: v.code, amountMinor: 45000 }]));
    const s1 = (await api().post(`/corporate/agreements/${ag}/settlements`).set(as(owner, tenantId)).send({ periodFrom: today, periodTo: today }).expect(201)).body;
    await api().post(`/corporate/settlements/${s1.id}/void`).set(as(owner, tenantId)).send({ reason: 'Wrong period' }).expect(200);
    const s2 = (await api().post(`/corporate/agreements/${ag}/settlements`).set(as(owner, tenantId)).send({ periodFrom: today, periodTo: today }).expect(201)).body;
    expect(s2).toMatchObject({ billedMinor: 45000, dueMinor: 45000 });
    expect(s2.number).not.toBe(s1.number);
  });

  it('monthly allowance: employees from a CSV, one voucher each for the month, safe to run again, unused value carried over when the rules say so', async () => {
    const imported = (
      await api()
        .post(`/corporate/accounts/${company}/employees/import`)
        .set(as(owner, tenantId))
        .send({ csv: 'Employee number,Name,Phone,Email\nE001,Nimal Perera,0771112233,nimal@acme.lk\nE002,"Silva, Kumari",,\n,No number,,\n' })
        .expect(200)
    ).body;
    expect(imported).toMatchObject({ added: 2, updated: 0 });
    expect(imported.errors).toEqual([expect.objectContaining({ row: 3 })]);

    const ag = await startAgreement({ name: 'Staff allowance', model: 'MONTHLY_ALLOWANCE', allowanceMinor: 50000, allowanceCarryOver: true });
    const c = await campaignFor(ag, 'EMPLOYEE', 50000);
    const run = (await api().post(`/corporate/agreements/${ag}/allowance-runs`).set(as(owner, tenantId)).send({ period, campaignId: c.id }).expect(200)).body;
    expect(run).toMatchObject({ issued: 2, alreadyDone: 0, notDone: 0 });
    const again = (await api().post(`/corporate/agreements/${ag}/allowance-runs`).set(as(owner, tenantId)).send({ period, campaignId: c.id }).expect(200)).body;
    expect(again).toMatchObject({ issued: 0, alreadyDone: 2 });
    const allocations = (await api().get(`/corporate/agreements/${ag}/allocations?period=${period}`).set(as(owner, tenantId)).expect(200)).body;
    expect(allocations).toHaveLength(2);
    expect(allocations[0]).toMatchObject({ amountMinor: 50000, balanceMinor: 50000, expiresOn: monthEnd(period), voucherStatus: 'ACTIVE' });

    // Nimal uses part of this month's allowance; the rest moves to next month.
    const nimal = allocations.find((a: { employeeName: string }) => a.employeeName === 'Nimal Perera');
    await push(order(30, [{ code: nimal.code, amountMinor: 20000 }]));
    const next = (await api().post(`/corporate/agreements/${ag}/allowance-runs`).set(as(owner, tenantId)).send({ period: nextPeriod, campaignId: c.id }).expect(200)).body;
    expect(next).toMatchObject({ issued: 2, carriedMinor: 80000 });
    const nextAlloc = (await api().get(`/corporate/agreements/${ag}/allocations?period=${nextPeriod}`).set(as(owner, tenantId)).expect(200)).body;
    expect(nextAlloc.find((a: { employeeName: string }) => a.employeeName === 'Nimal Perera')).toMatchObject({ amountMinor: 80000, carriedMinor: 30000 });
    const old = (await api().get(`/vouchers/${nimal.voucherId}`).set(as(owner, tenantId)).expect(200)).body;
    expect(old).toMatchObject({ status: 'CANCELLED', balanceMinor: 0 });
  });

  it('an employee’s personal details can be removed; amounts stay', async () => {
    const list = (await api().get(`/corporate/accounts/${company}/employees`).set(as(owner, tenantId)).expect(200)).body;
    const e = list.find((x: { employeeRef: string }) => x.employeeRef === 'E002');
    await api().post(`/corporate/accounts/${company}/employees/${e.id}/erase`).set(as(owner, tenantId)).expect(200);
    const after = (await api().get(`/corporate/accounts/${company}/employees`).set(as(owner, tenantId)).expect(200)).body.find((x: { id: string }) => x.id === e.id);
    expect(after).toMatchObject({ name: 'Removed', phone: null, email: null, status: 'INACTIVE' });
  });

  it('another restaurant cannot see this company', async () => {
    await toChain(tenant2);
    await api().get(`/corporate/accounts/${company}`).set(as(other, tenant2)).expect(404);
    expect((await api().get('/corporate/accounts').set(as(other, tenant2)).expect(200)).body).toEqual([]);
    expect((await api().get('/corporate/settlements').set(as(other, tenant2)).expect(200)).body).toEqual([]);
  });
});

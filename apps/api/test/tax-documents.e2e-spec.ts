/**
 * Stage 10: the cloud issues VAT tax invoices, credit notes and commercial
 * invoices from till sales, numbers them centrally, and files them with a
 * RAMIS test double (never the real RAMIS).
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { orderTaxInput, type InvoiceRequest, type PosOrder, type PosOrderLine, type SyncPushEvent, type TaxDocumentView } from '@dineflow/shared-types';
import { calculateOrder, FakeFilingAdapter, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { TaxDocumentsModule } from '../src/tax-documents/tax-documents.module.js';
import { COUNTRY_FILING, localDate, type CountryFilingMap } from '../src/tax-documents/filing.js';
import { FilingService } from '../src/tax-documents/filing.service.js';
import type { UserEntity } from '../src/user-domain/user/entities/user.entity.js';
import { as, createTestApp, makeUser, pairTerminal, runE2e, setUpTenant } from './e2e-helpers.js';

let seq = 0;
const key = () => `tax-${process.pid}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
const orderId = (n: number) => `01938a6f-0000-7000-8000-${String(n).padStart(12, '0')}`;

function line(id: string, name: string, unitPriceMinor: number, taxCategory = 'STANDARD', quantity = 1): PosOrderLine {
  return {
    id,
    position: 1,
    productId: 'prod00000001',
    variantId: null,
    name,
    variantName: null,
    modifiers: [],
    quantity,
    unitPriceMinor,
    priceMode: 'INCLUSIVE',
    taxCategory,
    unitCode: 'PLATE',
    kitchenStation: null,
    note: null,
    lineDiscountMinor: 0,
    taxMinor: 0,
    totalMinor: 0,
    sentAt: null,
    voidedAt: null,
    voidReason: null,
  };
}

/**
 * The test sales happen two hours before the test runs, so the 28-day issue rules always
 * see a fresh sale. (A fixed date made these tests fail from 9 Dec 2026 onwards.)
 */
const SALE_AT = new Date(Date.now() - 2 * 60 * 60 * 1000);
const at = (minutes: number) => new Date(SALE_AT.getTime() + minutes * 60 * 1000).toISOString();
const SALE_DAY = localDate(SALE_AT, 'Asia/Colombo');
const [saleY, saleM, saleD] = SALE_DAY.split('-');

/** A sale as a till sends it, with totals from the real Sri Lanka pack. */
function sale(n: number, opts: { status?: PosOrder['status']; version?: number; request?: InvoiceRequest | null; lines?: PosOrderLine[] } = {}): PosOrder {
  const id = orderId(n);
  const status = opts.status ?? 'PAID';
  const lines = opts.lines ?? [line(`${id.slice(0, -3)}L01`, 'Chicken biryani', 180000, 'STANDARD', 2)];
  const base: PosOrder = {
    id,
    receiptNo: `T1-${String(n).padStart(6, '0')}`,
    status,
    channel: 'TAKEAWAY',
    tableLabel: null,
    guests: null,
    customerName: null,
    customerPhone: null,
    deliveryAddress: null,
    note: null,
    orderDiscount: null,
    netMinor: 0,
    taxMinor: 0,
    totalMinor: 0,
    discountMinor: 0,
    taxBreakdown: [],
    packVersion: SRI_LANKA_PACK.version,
    businessDate: SALE_DAY,
    openedBy: 'staff0000001',
    openedAt: at(0),
    updatedAt: at(0),
    version: opts.version ?? 1,
    voidReason: status === 'REFUNDED' ? 'Wrong order' : null,
    payments: [],
    paidAt: status === 'PAID' || status === 'REFUNDED' ? at(10) : null,
    shiftId: null,
    kitchenTickets: [],
    invoiceRequest: opts.request ?? null,
    lines,
  };
  const r = calculateOrder(SRI_LANKA_PACK, orderTaxInput(base) as OrderInput);
  return { ...base, netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
}

const taxInvoice = (tin = '987654321'): InvoiceRequest => ({
  kind: 'TAX_INVOICE',
  buyerTin: tin,
  buyerName: 'Lanka Traders (Pvt) Ltd',
  buyerAddress: '10 Galle Road, Colombo 03',
  requestedBy: 'staff0000001',
  requestedAt: at(9),
});

const event = (o: PosOrder): SyncPushEvent => ({ idempotencyKey: key(), type: 'order.updated', aggregateId: o.id, payload: o, createdAt: o.updatedAt });

runE2e('Stage 10: tax documents issued in the cloud (e2e)', () => {
  let app: INestApplication;
  let owner: UserEntity;
  let rival: UserEntity;
  let rivalTenant: string;
  let tenantId: string;
  let branchId: string;
  let till1: string;
  let ramis: FakeFilingAdapter;
  const ym = () => {
    const [y, m] = localDate(new Date(), 'Asia/Colombo').split('-');
    return `${y!.slice(2)}${['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][Number(m) - 1]}`;
  };

  beforeAll(async () => {
    process.env.RAMIS_ADAPTER = 'fake';
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, TaxDocumentsModule]);
    ramis = (app.get(COUNTRY_FILING) as CountryFilingMap).get('LK')!.adapter as FakeFilingAdapter;
    owner = await makeUser(app, 'tax-owner@example.com');
    rival = await makeUser(app, 'tax-rival@example.com');
    const t = await setUpTenant(app, owner, 'Tax Cafe', 'TC1');
    tenantId = t.tenantId;
    branchId = t.branchId;
    till1 = await pairTerminal(app, owner, tenantId, branchId, 'T1');
    rivalTenant = (await setUpTenant(app, rival, 'Rival Cafe', 'RC1')).tenantId;
  });

  afterAll(async () => {
    delete process.env.RAMIS_ADAPTER;
    await app?.close();
  });

  const server = () => app.getHttpServer();
  const push = async (...orders: PosOrder[]) =>
    (await request(server()).post('/sync/push').set('Authorization', till1).send({ events: orders.map(event) }).expect(200)).body;
  const tillDocs = async (n: number) =>
    (await request(server()).get('/sync/documents').query({ posOrderId: orderId(n) }).set('Authorization', till1).expect(200)).body as {
      request: { status: string; problem: string | null } | null;
      documents: TaxDocumentView[];
    };
  const sql = (q: string, p: unknown[] = []) => app.get(DataSource).query(q, p);

  it('issues a numbered VAT tax invoice for a paid till sale and files it', async () => {
    await push(sale(1, { request: taxInvoice() }));
    const { request: r, documents } = await tillDocs(1);
    expect(r).toEqual({ status: 'ISSUED', problem: null });
    expect(documents).toHaveLength(1);
    const doc = documents[0]!;
    const today = localDate(new Date(), 'Asia/Colombo').split('-');
    expect(doc).toMatchObject({
      type: 'TAX_INVOICE',
      title: 'TAX INVOICE',
      documentNumber: `${ym()}_TC1_00001`,
      issueDate: `${today[1]}/${today[2]}/${today[0]}`,
      supplyDate: `${saleM}/${saleD}/${saleY}`,
      supplier: { tin: '123456789', name: 'Tax Cafe (Pvt) Ltd', address: '1 Main Street, Colombo' },
      buyer: { tin: '987654321', name: 'Lanka Traders (Pvt) Ltd' },
      receiptNo: 'T1-000001',
      currencyCode: 'LKR',
      filingStatus: 'ACCEPTED',
      otherLines: [],
    });
    // 2 x 1,800.00 incl. 18% VAT.
    expect(doc.lines).toEqual([expect.objectContaining({ description: 'Chicken biryani', quantity: 2, unitCode: 'PLATE', netMinor: 305085, taxMinor: 54915, totalMinor: 360000, rateBasisPoints: 1800 })]);
    expect({ net: doc.netMinor, tax: doc.taxMinor, total: doc.totalMinor }).toEqual({ net: 305085, tax: 54915, total: 360000 });
    expect(ramis.received.map((d) => d.documentNumber)).toContain(doc.documentNumber);

    // Sending the same order again does not issue a second invoice.
    await push({ ...sale(1, { request: taxInvoice(), version: 2 }) });
    expect((await tillDocs(1)).documents).toHaveLength(1);
  });

  it('waits while the order is open (till offline or not paid yet) and issues when it is paid', async () => {
    await push(sale(2, { status: 'OPEN', request: taxInvoice() }));
    expect((await tillDocs(2)).request).toEqual({ status: 'WAITING', problem: null });
    const requests = (await request(server()).get(`/branches/${branchId}/invoice-requests`).set(as(owner, tenantId)).expect(200)).body;
    expect(requests).toEqual([expect.objectContaining({ receiptNo: 'T1-000002', status: 'WAITING', level: 'OK', issueLimitDays: 28 })]);

    await push(sale(2, { status: 'PAID', version: 2, request: taxInvoice() }));
    expect((await tillDocs(2)).documents.map((d) => d.documentNumber)).toEqual([`${ym()}_TC1_00002`]);
  });

  it('gives continuous numbers with no gaps when many invoices are issued at once', async () => {
    const orders = [10, 11, 12, 13, 14, 15].map((n) => sale(n));
    await push(...orders);
    await Promise.all(
      orders.map((o) =>
        request(server())
          .post(`/branches/${branchId}/orders/${o.id}/invoice-request`)
          .set(as(owner, tenantId))
          .send({ kind: 'TAX_INVOICE', buyerTin: '987654321', buyerName: 'Buyer', buyerAddress: 'Colombo' })
          .expect(201),
      ),
    );
    const rows = (await sql(`SELECT seq FROM tax_document WHERE "tenantId" = $1 AND type = 'TAX_INVOICE' ORDER BY seq`, [tenantId])) as { seq: number }[];
    expect(rows.map((r) => r.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('blocks a request it cannot issue, and says why', async () => {
    await push(sale(3, { request: taxInvoice('12345') }));
    expect((await tillDocs(3)).request).toEqual({ status: 'BLOCKED', problem: expect.stringMatching(/9 digits/) });

    // Till totals that do not match the cloud's: a manager must look first.
    const tampered = { ...sale(4, { request: taxInvoice() }), taxMinor: 1, netMinor: 359999 };
    await push(tampered);
    expect((await tillDocs(4)).request?.problem).toMatch(/differ/);
    expect((await tillDocs(4)).documents).toEqual([]);
  });

  it('lists exempt items separately on a tax invoice', async () => {
    const id = orderId(5).slice(0, -3);
    await push(sale(5, { request: taxInvoice(), lines: [line(`${id}L01`, 'Kottu', 150000), line(`${id}L02`, 'Bottled water', 20000, 'EXEMPT')] }));
    const doc = (await tillDocs(5)).documents[0]!;
    expect(doc.lines.map((l) => l.description)).toEqual(['Kottu']);
    expect(doc.otherLines).toEqual([expect.objectContaining({ description: 'Bottled water', taxMinor: 0, totalMinor: 20000 })]);
    expect(doc.totalMinor).toBe(150000);
  });

  it('issues a commercial invoice, marked not a tax invoice, outside the IRD series and not filed', async () => {
    await push(sale(6, { request: { ...taxInvoice(), kind: 'COMMERCIAL_INVOICE', buyerTin: null, buyerName: 'Saman Perera' } }));
    const doc = (await tillDocs(6)).documents[0]!;
    expect(doc).toMatchObject({ type: 'COMMERCIAL_INVOICE', documentNumber: 'CI-TC1-000001', notices: ['This is not a tax invoice.'], filingStatus: 'NOT_REQUIRED' });
  });

  it('issues a credit note when a sale with a tax invoice is refunded, and cancels a waiting request when the sale is voided', async () => {
    await push(sale(1, { status: 'REFUNDED', version: 3, request: taxInvoice() }));
    const docs = (await tillDocs(1)).documents;
    expect(docs.map((d) => d.type)).toEqual(['TAX_INVOICE', 'CREDIT_NOTE']);
    expect(docs[1]).toMatchObject({
      title: 'CREDIT NOTE',
      documentNumber: `${ym()}_TC1CN_00001`,
      relatesToNumber: `${ym()}_TC1_00001`,
      reason: 'Refunded on the till: Wrong order',
      totalMinor: 360000,
      filingStatus: 'ACCEPTED',
    });

    await push(sale(7, { status: 'OPEN', request: taxInvoice() }));
    await push(sale(7, { status: 'VOIDED', version: 2, request: taxInvoice() }));
    expect((await tillDocs(7)).request?.status).toBe('CANCELLED');
  });

  it('never lets an issued document be changed or deleted, even directly in the database', async () => {
    await expect(sql(`UPDATE tax_document SET "totalMinor" = 1 WHERE "tenantId" = $1`, [tenantId])).rejects.toThrow(/cannot be changed/);
    await expect(sql(`DELETE FROM tax_document WHERE "tenantId" = $1`, [tenantId])).rejects.toThrow(/cannot be changed/);
  });

  it('keeps documents pending while RAMIS does not answer, logs the outage, and retries', async () => {
    ramis.mode = 'fail';
    await push(sale(20, { request: taxInvoice() }));
    const doc = (await tillDocs(20)).documents[0]!;
    expect(doc.filingStatus).toBe('PENDING');
    const [t] = await sql(`SELECT attempts, "lastError" FROM ramis_transmission WHERE "documentId" = $1`, [doc.id]);
    expect(t).toMatchObject({ attempts: 1, lastError: expect.stringMatching(/no answer/) });
    const outage = (await request(server()).get('/tax-filing/exceptions').set(as(owner, tenantId)).expect(200)).body;
    expect(outage[0]).toMatchObject({ kind: 'LINK_DOWN', endedAt: null, documentIds: [doc.id] });

    ramis.mode = 'accept';
    await sql(`UPDATE ramis_transmission SET "nextAttemptAt" = now() WHERE "documentId" = $1`, [doc.id]);
    const summary = (await request(server()).post('/tax-filing/send-now').set(as(owner, tenantId)).expect(200)).body;
    expect(summary).toMatchObject({ pending: 0, link: { connected: true } });
    const after = (await request(server()).get('/tax-filing/exceptions').set(as(owner, tenantId)).expect(200)).body;
    expect(after.find((e: { kind: string }) => e.kind === 'LINK_DOWN').endedAt).not.toBeNull();
  });

  it('records a rejection, and closes it when a credit note corrects the invoice', async () => {
    ramis.mode = 'reject';
    await push(sale(21, { request: taxInvoice() }));
    const doc = (await tillDocs(21)).documents[0]!;
    expect(doc.filingStatus).toBe('REJECTED');
    ramis.mode = 'accept';
    const note = (await request(server()).post(`/tax-documents/${doc.id}/credit-note`).set(as(owner, tenantId)).send({ reason: 'Rejected by RAMIS: wrong buyer TIN' }).expect(201)).body;
    expect(note).toMatchObject({ type: 'CREDIT_NOTE', relatesToNumber: doc.documentNumber });
    await request(server()).post(`/tax-documents/${doc.id}/credit-note`).set(as(owner, tenantId)).send({ reason: 'again' }).expect(409);
    const register = (await request(server()).get('/tax-filing/exceptions').set(as(owner, tenantId)).expect(200)).body;
    expect(register.find((e: { kind: string }) => e.kind === 'REJECTED')).toMatchObject({ documentIds: [doc.id], endedAt: expect.any(String) });
  });

  it('exports pending documents as CSV and records a manual filing in the exception register', async () => {
    ramis.mode = 'fail';
    await push(sale(22, { request: taxInvoice() }));
    ramis.mode = 'accept';
    const doc = (await tillDocs(22)).documents[0]!;
    const csv = await request(server()).get('/tax-filing/export.csv').set(as(owner, tenantId)).expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain(`TAX_INVOICE,${doc.documentNumber},`);
    expect(csv.text).toContain(',3600.00,LKR,');

    await request(server()).post('/tax-filing/filed-manually').set(as(owner, tenantId)).send({ documentIds: [doc.id], reference: 'ESVC-778812' }).expect(200);
    const view = (await request(server()).get(`/tax-documents/${doc.id}`).set(as(owner, tenantId)).expect(200)).body;
    expect(view.filing).toMatchObject({ status: 'FILED_MANUALLY', reference: 'ESVC-778812' });
    const register = (await request(server()).get('/tax-filing/exceptions').set(as(owner, tenantId)).expect(200)).body;
    expect(register.find((e: { kind: string }) => e.kind === 'FILED_MANUALLY')).toMatchObject({ documentIds: [doc.id], confirmedBy: owner.id });
    // Accepted documents cannot be marked as filed by hand.
    const accepted = (await tillDocs(2)).documents[0]!;
    await request(server()).post('/tax-filing/filed-manually').set(as(owner, tenantId)).send({ documentIds: [accepted.id], reference: 'X' }).expect(400);
  });

  it('keeps each tenant to its own documents', async () => {
    const doc = (await tillDocs(2)).documents[0]!;
    await request(server()).get(`/tax-documents/${doc.id}`).set(as(rival, rivalTenant)).expect(404);
    await request(server()).get(`/branches/${branchId}/tax-documents`).query({ from: '2026-01-01', to: '2030-01-01' }).set(as(rival, rivalTenant)).expect(200).expect([]);
    const mine = (await request(server()).get(`/branches/${branchId}/tax-documents`).query({ from: '2026-01-01', to: '2030-01-01' }).set(as(owner, tenantId)).expect(200)).body;
    expect(mine.length).toBeGreaterThan(5);
  });

  it('sends due documents from the retry job too', async () => {
    expect(await app.get(FilingService).sendDue()).toBe(0);
  });
});

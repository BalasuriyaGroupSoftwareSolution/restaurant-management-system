import { describe, expect, it } from 'vitest';
import { fakeNetworkPrinter, setUpSellingTill } from '../test-helpers.js';

/**
 * Stage 10: the till records a customer's tax invoice request with the sale;
 * the cloud issues the invoice. The till never numbers or issues one itself.
 */
async function till() {
  const t = await setUpSellingTill();
  const printer = await fakeNetworkPrinter();
  await t.pos.pin.signIn('staff0000002', '1357');
  expect(t.pos.setPrinter({ type: 'NETWORK', host: '127.0.0.1', port: printer.port, columns: 48 }).ok).toBe(true);
  await t.pos.pin.signIn('staff0000001', '2580');
  t.pos.shifts.open(0);
  return { ...t, printer };
}

const ascii = (b: Buffer) => b.toString('latin1');
const buyer = { kind: 'TAX_INVOICE' as const, buyerTin: '987 654 321', buyerName: 'Lanka Traders (Pvt) Ltd', buyerAddress: '10 Galle Road, Colombo 03' };

describe('Tax invoice requests', () => {
  it('checks the TIN and the details before saving the request with the order', async () => {
    const { pos, printer } = await till();
    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
    expect(() => pos.requestInvoice(o.id, { ...buyer, buyerTin: '12345' })).toThrow(/9 digits/);
    expect(() => pos.requestInvoice(o.id, { ...buyer, buyerName: '' })).toThrow(/name and address/);
    const saved = pos.requestInvoice(o.id, buyer);
    expect(saved.invoiceRequest).toMatchObject({ kind: 'TAX_INVOICE', buyerTin: '987654321', requestedBy: 'staff0000001' });
    // Saved in the outbox with the order, in the same transaction.
    const queued = pos.database.prepare(`SELECT payload FROM outbox WHERE type = 'order.invoice_requested'`).get() as { payload: string };
    expect(JSON.parse(queued.payload).invoiceRequest.buyerName).toBe('Lanka Traders (Pvt) Ltd');
    // Removed again before payment.
    expect(pos.requestInvoice(o.id, null).invoiceRequest).toBeNull();
    await printer.close();
    pos.close();
  });

  it('online: the cloud issues the tax invoice and the till prints it instead of a receipt; a reprint says COPY ONLY', async () => {
    const { pos, printer, cloud } = await till();
    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
    pos.requestInvoice(o.id, buyer);
    const paid = await pos.pay(o.id, { method: 'CASH', tenderedMinor: 180000 });
    expect(paid.invoice).toMatchObject({ status: 'ISSUED', documents: [expect.objectContaining({ documentNumber: '26DEC_BR1_00001', printCount: 1 })] });
    expect(cloud.orders.get(o.id)?.invoiceRequest?.buyerTin).toBe('987654321');
    await printer.settle();
    const doc = ascii(printer.jobs[0]!);
    for (const text of ['TAX INVOICE', '26DEC_BR1_00001', 'Date of supply', 'TIN 987654321', 'Lanka Traders', 'TIN 123456789', 'VAT @ 18%', 'TOTAL LKR']) expect(doc).toContain(text);
    expect(doc).not.toContain('COPY ONLY');
    expect(ascii(printer.jobs[1]!)).toContain('\x1bp\x00'); // cash: the drawer still opens

    const docId = paid.invoice!.documents[0]!.id;
    expect((await pos.printTaxDocument(docId)).ok).toBe(true);
    await printer.settle();
    expect(ascii(printer.jobs[2]!)).toContain('COPY ONLY');
    await printer.close();
    pos.close();
  });

  it('offline: the sale goes through with a receipt that says the tax invoice will follow; the cloud issues it after sync', async () => {
    const { pos, printer, cloud } = await till();
    cloud.mode = 'offline';
    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
    pos.requestInvoice(o.id, buyer);
    const paid = await pos.pay(o.id, { method: 'CASH', tenderedMinor: 180000 });
    expect(paid.order.status).toBe('PAID');
    expect(paid.invoice?.status).toBe('OFFLINE');
    expect(paid.printed).toBe(true);
    await printer.settle();
    const receipt = ascii(printer.jobs[0]!);
    expect(receipt).toContain('RECEIPT T1-000001');
    expect(receipt).toContain('This is not a tax invoice.');
    expect(receipt).toContain('TAX INVOICE TO FOLLOW');
    expect(cloud.orders.has(o.id)).toBe(false);

    // Back online: the request reaches the cloud with the order, and the invoice is issued and printed.
    cloud.mode = 'ok';
    const later = await pos.issueTaxInvoice(o.id);
    expect(later).toMatchObject({ status: 'ISSUED', printed: true });
    await printer.settle();
    expect(ascii(printer.jobs[1]!)).toContain('TAX INVOICE');
    await printer.close();
    pos.close();
  });

  it('tells the cashier when the cloud cannot issue the invoice, and still prints a receipt', async () => {
    const { pos, printer, cloud } = await till();
    cloud.invoiceProblem = 'Tax Cafe (Pvt) Ltd is not set up as VAT-registered with a TIN';
    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
    pos.requestInvoice(o.id, buyer);
    const paid = await pos.pay(o.id, { method: 'CASH', tenderedMinor: 180000 });
    expect(paid.invoice).toMatchObject({ status: 'BLOCKED', problem: expect.stringMatching(/VAT-registered/), documents: [] });
    expect(paid.printed).toBe(true);
    await printer.settle();
    expect(ascii(printer.jobs[0]!)).toContain('TAX INVOICE TO FOLLOW');
    // Only one request per paid sale from the till; changes are made in the dashboard.
    expect(() => pos.requestInvoice(o.id, buyer)).toThrow(/already requested/);
    await printer.close();
    pos.close();
  });

  it('issues an invoice with the customer name (not a tax invoice) for a buyer without a TIN', async () => {
    const { pos, printer } = await till();
    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
    pos.requestInvoice(o.id, { kind: 'COMMERCIAL_INVOICE', buyerName: 'Saman Perera', buyerAddress: 'Kandy' });
    const paid = await pos.pay(o.id, { method: 'CASH', tenderedMinor: 180000 });
    expect(paid.invoice?.documents[0]).toMatchObject({ type: 'COMMERCIAL_INVOICE', documentNumber: 'CI-BR1-000001' });
    await printer.settle();
    const doc = ascii(printer.jobs[0]!);
    expect(doc).toContain('This is not a tax invoice.');
    expect(doc).not.toContain('VAT @');
    await printer.close();
    pos.close();
  });
});

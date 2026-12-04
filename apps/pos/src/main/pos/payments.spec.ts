import { FakeCardProvider, fakeNetworkPrinter, setUpSellingTill } from '../test-helpers.js';
import { toEscPos, row, wrap } from '../printing/escpos.js';

const KUMARI = { staffId: 'staff0000002', pin: '1357' }; // manager

async function tillWithPrinter(cards?: FakeCardProvider) {
  const t = await setUpSellingTill({ cards });
  const printer = await fakeNetworkPrinter();
  await t.pos.pin.signIn('staff0000002', '1357');
  expect(t.pos.setPrinter({ type: 'NETWORK', host: '127.0.0.1', port: printer.port, columns: 48 }).ok).toBe(true);
  await t.pos.pin.signIn('staff0000001', '2580');
  return { ...t, printer };
}

const biryani = (pos: Awaited<ReturnType<typeof setUpSellingTill>>['pos'], quantity = 1) => {
  const o = pos.orders.create({ channel: 'TAKEAWAY', customerName: 'Saman' });
  return pos.orders.addLine(o.id, { productId: 'p-biryani', quantity });
};
const ascii = (b: Buffer) => b.toString('latin1');

describe('Payments and receipts', () => {
  it('needs an open shift, takes cash, gives change, prints the receipt and opens the drawer', async () => {
    const { pos, printer } = await tillWithPrinter();
    const order = biryani(pos);
    await expect(pos.pay(order.id, { method: 'CASH', tenderedMinor: 200000 })).rejects.toThrow(/Open a shift/);
    pos.shifts.open(500000);
    await expect(pos.pay(order.id, { method: 'CASH', tenderedMinor: 0 })).rejects.toThrow(/cash received/);

    const result = await pos.pay(order.id, { method: 'CASH', tenderedMinor: 200000 });
    expect(result.order).toMatchObject({ status: 'PAID', shiftId: pos.shifts.current()!.id });
    expect(result.order.payments).toEqual([expect.objectContaining({ method: 'CASH', status: 'APPROVED', amountMinor: 180000, tenderedMinor: 200000, changeMinor: 20000 })]);
    expect(result.printed).toBe(true);
    await printer.settle();
    const receipt = ascii(printer.jobs[0]!);
    for (const text of ['Lanka Bites', 'RECEIPT T1-000001', '1 x Biryani', 'TOTAL LKR (incl. VAT)', '1,800.00', 'Cash', '2,000.00', 'Change', '200.00', 'This is not a tax invoice.']) {
      expect(receipt).toContain(text);
    }
    expect(receipt).toContain('\x1bp\x00'); // drawer pulse
    expect(() => pos.orders.addLine(order.id, { productId: 'p-tea', variantId: 'v-tea-small', quantity: 1 })).toThrow(/paid/);

    // A reprint says COPY and does not open the drawer.
    expect((await pos.printReceipt(order.id)).ok).toBe(true);
    await printer.settle();
    expect(ascii(printer.jobs[1]!)).toContain('COPY');
    expect(ascii(printer.jobs[1]!)).not.toContain('\x1bp\x00');
    await printer.close();
    pos.close();
  });

  it('splits a bill between the bank card machine and cash', async () => {
    const { pos, printer } = await tillWithPrinter();
    pos.shifts.open(0);
    const order = biryani(pos);
    await expect(pos.pay(order.id, { method: 'CARD_TERMINAL', amountMinor: 100000, reference: '!' })).rejects.toThrow(/approval code/);
    await expect(pos.pay(order.id, { method: 'CARD_TERMINAL', amountMinor: 999999, reference: 'A1B2C3' })).rejects.toThrow(/not more than what is due/);
    let r = await pos.pay(order.id, { method: 'CARD_TERMINAL', amountMinor: 100000, reference: 'a1b2c3', cardLast4: '1234' });
    expect(r.order.status).toBe('OPEN');
    r = await pos.pay(order.id, { method: 'CASH', tenderedMinor: 80000 });
    expect(r.order.status).toBe('PAID');
    await printer.settle();
    expect(ascii(printer.jobs[0]!)).toContain('Approval A1B2C3 card ****1234');
    await printer.close();
    pos.close();
  });

  it('never marks a provider card payment approved without the provider saying so', async () => {
    const cards = new FakeCardProvider();
    const { pos, cloud, printer } = await tillWithPrinter(cards);
    pos.shifts.open(0);
    const order = biryani(pos);

    // Offline: refused, with what to do instead.
    cloud.mode = 'offline';
    await pos.checkIn();
    await expect(pos.pay(order.id, { method: 'CARD_INTEGRATED', amountMinor: 180000 })).rejects.toThrow(/need the internet/);
    cloud.mode = 'ok';
    await pos.checkIn();

    // No answer from the provider: PENDING, saved before the charge was sent.
    cards.next = 'NO_ANSWER';
    cards.onCharge = () => {
      const saved = pos.database.prepare(`SELECT status FROM payments`).all() as { status: string }[];
      expect(saved).toEqual([{ status: 'PENDING' }]);
    };
    let r = await pos.pay(order.id, { method: 'CARD_INTEGRATED', amountMinor: 180000 });
    expect(r.order.status).toBe('OPEN');
    expect(r.order.payments[0]).toMatchObject({ status: 'PENDING' });
    await expect(pos.pay(order.id, { method: 'CASH', tenderedMinor: 180000 })).rejects.toThrow(/still waiting/);
    expect(() => pos.shifts.close(0, 'x')).toThrow(/still waiting/);

    // Asking again: the provider approved it after all.
    const checked = await pos.orders.checkPendingCard(order.id);
    expect(checked.status).toBe('PAID');
    expect(checked.payments[0]).toMatchObject({ status: 'APPROVED', reference: 'PRV-2' });

    // Declined: the order stays open and can be paid another way.
    const second = biryani(pos);
    cards.onCharge = null;
    cards.next = { status: 'DECLINED', reason: 'Insufficient funds' };
    r = await pos.pay(second.id, { method: 'CARD_INTEGRATED', amountMinor: 180000 });
    expect(r.order).toMatchObject({ status: 'OPEN', payments: [expect.objectContaining({ status: 'DECLINED' })] });
    r = await pos.pay(second.id, { method: 'CASH', tenderedMinor: 180000 });
    expect(r.order.status).toBe('PAID');
    await printer.close();
    pos.close();
  });

  it('refunds a paid order with a manager PIN and counts it in the shift', async () => {
    const { pos, printer } = await tillWithPrinter();
    pos.shifts.open(500000);
    const order = biryani(pos, 2);
    await pos.pay(order.id, { method: 'CASH', tenderedMinor: 360000 });
    await expect(pos.orders.refund(order.id, 'Cold food')).rejects.toMatchObject({ needsApproval: true });
    const refunded = await pos.orders.refund(order.id, 'Cold food', KUMARI);
    expect(refunded.status).toBe('REFUNDED');
    expect(refunded.payments.at(-1)).toMatchObject({ method: 'CASH', amountMinor: -360000, refundOf: refunded.payments[0]!.id, takenBy: KUMARI.staffId });
    expect(pos.shifts.current()!.totals).toMatchObject({ orders: 1, salesMinor: 360000, refundsMinor: 360000, expectedCashMinor: 500000 });
    await printer.close();
    pos.close();
  });
});

describe('Shifts', () => {
  it('opens with a float, records cash in and out, and closes with a count and the reason for any difference', async () => {
    const { pos, printer } = await tillWithPrinter();
    const shift = pos.shifts.open(500000);
    expect(() => pos.shifts.open(0)).toThrow(/already open/);
    await pos.pay(biryani(pos).id, { method: 'CASH', tenderedMinor: 200000 }); // 1,800.00 cash
    const card = biryani(pos);
    await pos.pay(card.id, { method: 'CARD_TERMINAL', amountMinor: 180000, reference: 'XY99' });
    await pos.shifts.cashMovement('PAY_OUT', 50000, 'Bought ice');
    await expect(pos.shifts.cashMovement('NO_SALE', 0, 'Change for a customer')).rejects.toMatchObject({ needsApproval: true });
    await pos.shifts.cashMovement('NO_SALE', 0, 'Change for a customer', KUMARI);

    const x = pos.shifts.current()!.totals;
    expect(x).toMatchObject({ orders: 2, salesMinor: 360000, byMethod: { CASH: 180000, CARD_TERMINAL: 180000, CARD_INTEGRATED: 0 }, payOutsMinor: 50000 });
    expect(x.expectedCashMinor).toBe(500000 + 180000 - 50000);

    expect(() => pos.shifts.close(620000, null)).toThrow(/does not match/);
    const closed = pos.shifts.close(620000, 'Gave 100 too much change');
    expect(closed).toMatchObject({ status: 'CLOSED', expectedCashMinor: 630000, countedCashMinor: 620000, varianceMinor: -10000 });
    expect(pos.shifts.current()).toBeNull();
    expect((await pos.printShift(shift.id)).ok).toBe(true);
    await printer.settle();
    const z = ascii(printer.jobs.at(-1)!);
    expect(z).toContain('SHIFT CLOSE (Z)');
    expect(z).toContain('-100.00');

    const types = (pos.database.prepare(`SELECT type FROM outbox WHERE type LIKE 'shift.%' ORDER BY seq`).all() as { type: string }[]).map((r) => r.type);
    expect(types).toEqual(['shift.opened', 'shift.cash_movement', 'shift.cash_movement', 'shift.closed']);
    await printer.close();
    pos.close();
  });
});

describe('ESC/POS', () => {
  it('lays out rows and wraps text to the paper width', () => {
    expect(row('Biryani', '1,800.00', 20)).toBe('Biryani     1,800.00');
    expect(row('A very long dish name indeed', '9.00', 20)).toHaveLength(20);
    expect(wrap('one two three four', 9)).toEqual(['one two', 'three', 'four']);
  });

  it('prints letters it cannot show as ?', () => {
    const bytes = toEscPos({ parts: [{ kind: 'text', text: 'කොත්තු Kottu' }], openDrawer: false }, 32).toString('latin1');
    expect(bytes).toContain('?????? Kottu');
    expect(bytes).toContain('\x1dVB'); // cut
  });
});

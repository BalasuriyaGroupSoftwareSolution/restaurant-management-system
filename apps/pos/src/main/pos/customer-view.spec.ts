import { setUpSellingTill } from '../test-helpers.js';
import { pickCustomerScreen } from './customer-view.js';
import type { CustomerView } from '../../shared/customer-display.js';

type Bill = Exclude<CustomerView, { kind: 'IDLE' }>;
const rowsAddUp = (v: Bill) => v.lines.reduce((s, l) => s + l.amountMinor, 0) - v.discountMinor + v.taxAddedMinor + v.serviceChargeMinor === v.totalMinor;

describe('Customer display: what the customer sees', () => {
  it('follows an order from welcome to items, payment and change', async () => {
    const { pos } = await setUpSellingTill();
    pos.shifts.open(0);
    expect(pos.customerView(null, 'ORDER')).toEqual({ kind: 'IDLE', businessName: 'Lanka Bites', branchName: expect.any(String) });

    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    expect(pos.customerView(o.id, 'ORDER').kind).toBe('IDLE'); // nothing on it yet
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 2 });
    const bill = pos.customerView(o.id, 'ORDER') as Bill;
    expect(bill).toMatchObject({ kind: 'ORDER', currencyCode: 'LKR', itemCount: 2, totalMinor: 360000, dueMinor: 360000, changeMinor: 0 });
    expect(bill.lines).toEqual([expect.objectContaining({ name: 'Biryani', quantity: 2, amountMinor: 360000, free: false })]);

    // Part by card: the customer sees what is left.
    await pos.pay(o.id, { method: 'CARD_TERMINAL', amountMinor: 100000, reference: 'A1B2C3' });
    expect(pos.customerView(o.id, 'PAYING')).toMatchObject({ kind: 'PAYING', paidMinor: 100000, dueMinor: 260000 });

    await pos.pay(o.id, { method: 'CASH', tenderedMinor: 300000 });
    expect(pos.customerView(o.id, 'PAID')).toMatchObject({ kind: 'PAID', dueMinor: 0, cashReceivedMinor: 300000, changeMinor: 40000 });
    // Opened again later to reprint or refund: the next customer must not see it.
    expect(pos.customerView(o.id, 'ORDER').kind).toBe('IDLE');
    pos.close();
  });

  it('adds up with a discount, and leaves out voided items', async () => {
    const { pos } = await setUpSellingTill();
    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    const withTea = pos.orders.addLine(o.id, { productId: 'p-tea', variantId: 'v-tea-small', quantity: 3 });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
    await pos.orders.setOrderDiscount(o.id, { type: 'PERCENT', basisPoints: 1000 });
    const before = pos.customerView(o.id, 'ORDER') as Bill;
    expect(before.discountMinor).toBeGreaterThan(0);
    expect(before.lines).toHaveLength(2);
    expect(rowsAddUp(before)).toBe(true);

    await pos.orders.voidLine(o.id, withTea.lines[0]!.id, 'Changed mind');
    const after = pos.customerView(o.id, 'ORDER') as Bill;
    expect(after.lines.map((l) => l.name)).toEqual(['Biryani']);
    expect(rowsAddUp(after)).toBe(true);
    pos.close();
  });

  it('never carries the customer’s details or staff notes', async () => {
    const { pos } = await setUpSellingTill();
    const o = pos.orders.create({ channel: 'DELIVERY', customerName: 'Saman Perera', customerPhone: '0771234567', deliveryAddress: '5 Temple Road', note: 'VIP order' });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1, note: 'allergic to nuts' });
    const sent = JSON.stringify(pos.customerView(o.id, 'PAYING'));
    expect(sent).toContain('Biryani');
    for (const secret of ['Saman', '0771234567', 'Temple', 'VIP', 'nuts']) expect(sent).not.toContain(secret);
    pos.close();
  });

  it('shows the welcome screen for a voided or unknown order', async () => {
    const { pos } = await setUpSellingTill();
    const o = pos.orders.create({ channel: 'TAKEAWAY' });
    pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
    await pos.orders.voidOrder(o.id, 'Left');
    expect(pos.customerView(o.id, 'ORDER').kind).toBe('IDLE');
    expect(pos.customerView('no-such-order', 'ORDER').kind).toBe('IDLE');
    pos.close();
  });
});

describe('Customer display: settings and monitors', () => {
  it('is off until a manager turns it on, and stays on after a restart', async () => {
    const { pos, make } = await setUpSellingTill();
    expect(pos.customerDisplayConfig()).toEqual({ enabled: false, displayId: null });
    expect(pos.setCustomerDisplay({ enabled: true, displayId: null }).ok).toBe(false); // cashier
    await pos.pin.signIn('staff0000002', '1357');
    expect(pos.setCustomerDisplay({ enabled: 'yes' }).ok).toBe(false);
    expect(pos.setCustomerDisplay({ enabled: true, displayId: 7 })).toEqual({ ok: true });
    pos.close();
    const again = make();
    expect(again.customerDisplayConfig()).toEqual({ enabled: true, displayId: 7 });
    again.close();
  });

  it('never picks the monitor the till is on', () => {
    const on = (displayId: number | null) => ({ enabled: true, displayId });
    expect(pickCustomerScreen([1, 2], 1, { enabled: false, displayId: 2 })).toBeNull();
    expect(pickCustomerScreen([1], 1, on(null))).toBeNull();
    expect(pickCustomerScreen([1, 2], 1, on(null))).toBe(2);
    expect(pickCustomerScreen([1, 2], 2, on(null))).toBe(1); // the till was moved over
    expect(pickCustomerScreen([1, 2, 3], 1, on(3))).toBe(3);
    expect(pickCustomerScreen([1, 2], 2, on(2))).toBeNull(); // the till is on the chosen one
    expect(pickCustomerScreen([1, 9], 1, on(3))).toBe(9); // Windows gave the monitor a new number
    expect(pickCustomerScreen([1, 2, 9], 1, on(3))).toBeNull(); // could be the kitchen's
  });
});

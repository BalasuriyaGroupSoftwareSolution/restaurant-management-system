import { describe, expect, it, vi } from 'vitest';
import type { IncomingOrder } from '../../shared/ipc-contract.js';
import { fakeNetworkPrinter, setUpSellingTill } from '../test-helpers.js';

const order = (id: string, extra: Partial<IncomingOrder> = {}): IncomingOrder => ({
  id,
  number: 'O-7',
  source: 'ONLINE',
  channel: 'TAKEAWAY',
  tableLabel: null,
  customerName: 'Ruwan',
  customerPhone: '0771234567',
  deliveryAddress: null,
  deliveryFeeMinor: 0,
  note: 'Ring the bell',
  lines: [
    { productId: 'p-fried-rice', variantId: null, modifierIds: ['mod-egg'], quantity: 2, note: 'Spicy', name: 'Fried rice', variantName: null, modifiers: ['Egg'], totalMinor: 270000 },
    { productId: 'p-tea', variantId: 'v-tea-large', modifierIds: [], quantity: 1, note: null, name: 'Tea', variantName: 'Large', modifiers: [], totalMinor: 35000 },
  ],
  totalMinor: 305000,
  placedAt: '2026-12-04T05:00:00.000Z',
  missed: false,
  ...extra,
});

describe('Incoming orders (online store, kiosks, waiters)', () => {
  it('stays hidden until the plan has a digital ordering module', async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.incoming.orders = [order('inc-1')];
    expect(await pos.incomingOrders()).toMatchObject({ enabled: false, orders: [] });
  });

  it('takes an order in: the till order gets the lines, the cloud is told, and the kitchen gets a ticket', async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.features = ['online_ordering.basic'];
    await pos.checkIn();
    cloud.incoming.orders = [order('inc-1')];
    expect((await pos.incomingOrders()).orders.map((o) => o.number)).toEqual(['O-7']);

    const r = await pos.acceptIncoming('inc-1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const made = pos.orders.get(r.orderId);
    expect(made).toMatchObject({ channel: 'TAKEAWAY', customerName: 'Ruwan', status: 'SENT_TO_KITCHEN' });
    expect(made.note).toContain('Online O-7');
    expect(made.lines.map((l) => [l.name, l.quantity, l.unitPriceMinor])).toEqual([
      ['Fried rice', 2, 135000],
      ['Tea', 1, 35000],
    ]);
    expect(made.totalMinor).toBe(305000);
    expect(cloud.incoming.accepted).toEqual([{ id: 'inc-1', posOrderId: r.orderId, receiptNo: made.receiptNo }]);
    expect(pos.orders.kitchenTickets().length).toBeGreaterThan(0);
  });

  it('an order for later with a voucher and points tells the cashier what to apply at payment', async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.features = ['online_ordering.basic'];
    await pos.checkIn();
    cloud.incoming.orders = [order('inc-9', { scheduledFor: '2026-12-20T13:00:00.000Z', voucherCode: 'GIFT-ABCD', pointsToRedeem: 200, pointsValueMinor: 20000, customerId: 'not-on-this-till' })];
    const r = await pos.acceptIncoming('inc-9');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const made = pos.orders.get(r.orderId);
    expect(made.note).toContain('Voucher GIFT-ABCD to apply at payment');
    expect(made.note).toContain('Use 200 points (200.00)');
    expect(made.note).toContain('Ring the bell');
    // A customer this till does not have yet is matched by phone in the cloud later.
    expect(made.customerId ?? null).toBeNull();
  });

  it('another till got there first: the till order is voided before the kitchen sees it', async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.features = ['kiosk.basic'];
    await pos.checkIn();
    cloud.incoming.orders = [order('inc-2', { source: 'KIOSK', number: 'K-3' })];
    cloud.incoming.takenElsewhere.add('inc-2');
    const r = await pos.acceptIncoming('inc-2');
    expect(r).toMatchObject({ ok: false, message: 'Another till took this order' });
    expect(pos.orders.listOpen()).toEqual([]);
    expect(pos.orders.kitchenTickets()).toEqual([]);
  });

  it('declines with a reason; a menu item the till no longer sells is refused', async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.features = ['waiter.basic'];
    await pos.checkIn();
    cloud.incoming.orders = [order('inc-3'), order('inc-4', { lines: [{ productId: 'p-gone', variantId: null, modifierIds: [], quantity: 1, note: null, name: 'Gone', variantName: null, modifiers: [], totalMinor: 1 }] })];
    expect(await pos.rejectIncoming('inc-3', '  ')).toMatchObject({ ok: false });
    expect(await pos.rejectIncoming('inc-3', 'Sold out')).toEqual({ ok: true });
    expect(cloud.incoming.rejected).toEqual([{ id: 'inc-3', reason: 'Sold out' }]);
    expect(await pos.acceptIncoming('inc-4')).toMatchObject({ ok: false, message: 'This item is not on the menu any more' });
    expect(pos.orders.listOpen()).toEqual([]);
  });

  it("a waiter's next order goes on the table's open bill, and each order prints in the kitchen once", async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.features = ['online_ordering.basic'];
    await pos.checkIn();
    const kitchen = await fakeNetworkPrinter();
    await pos.pin.signIn('staff0000002', '1357');
    pos.setKitchenPrinter('MAIN', { type: 'NETWORK', host: '127.0.0.1', port: kitchen.port, columns: 48 });
    const waiter = (id: string, number: string) => order(id, { number, source: 'WAITER', channel: 'DINE_IN', tableLabel: '5', customerName: null, customerPhone: null, note: null });
    const take = async (id: string) => {
      const r = await pos.acceptIncoming(id);
      if (!r.ok) throw new Error(r.message);
      await vi.waitFor(() => expect(pos.orders.kitchenTickets().every((t) => t.printed)).toBe(true));
      return r.orderId;
    };
    cloud.incoming.orders = [waiter('inc-1', 'W-1')];
    const first = await take('inc-1');
    cloud.incoming.orders = [waiter('inc-2', 'W-2')];
    expect(await take('inc-2')).toBe(first);
    expect(pos.orders.listOpen()).toHaveLength(1);
    expect(pos.orders.get(first).lines).toHaveLength(4);
    await kitchen.settle();
    expect(kitchen.jobs.map((j) => /#(\d) TABLE 5/.exec(j.toString('latin1'))?.[1])).toEqual(['1', '2']);

    // Not while the table is paying, and not when the cloud says another till has it: the bill stays as it was.
    cloud.incoming.orders = [waiter('inc-3', 'W-3')];
    pos.showCustomer(first, 'PAYING');
    expect(await pos.acceptIncoming('inc-3')).toMatchObject({ ok: false, wait: true });
    pos.showCustomer(first, 'ORDER');
    cloud.incoming.takenElsewhere.add('inc-3');
    expect((await pos.acceptIncoming('inc-3')).ok).toBe(false);
    expect(pos.orders.get(first).lines.filter((l) => !l.voidedAt)).toHaveLength(4);
    await kitchen.close();
    pos.close();
  });

  it('only a manager can let waiter orders through by themselves', async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.features = ['online_ordering.basic'];
    await pos.checkIn();
    expect(pos.setAutoTakeWaiter(true).ok).toBe(false);
    await pos.pin.signIn('staff0000002', '1357');
    expect(pos.setAutoTakeWaiter(true)).toEqual({ ok: true });
    expect(await pos.incomingOrders()).toMatchObject({ autoWaiter: true });
    pos.close();
  });
});

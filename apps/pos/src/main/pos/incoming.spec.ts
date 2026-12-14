import { describe, expect, it } from 'vitest';
import type { IncomingOrder } from '../../shared/ipc-contract.js';
import { setUpSellingTill } from '../test-helpers.js';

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
});

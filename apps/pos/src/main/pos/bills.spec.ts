import { orderTaxInput, type PosOrder } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { setUpSellingTill } from '../test-helpers.js';

/** Fried rice with egg, 1,350.00 incl. VAT. */
const RICE = { productId: 'p-fried-rice', quantity: 3, modifierIds: ['mod-egg'] };
const MANAGER = { staffId: 'staff0000002', pin: '1357' };
const live = (o: PosOrder) => o.lines.filter((l) => !l.voidedAt);
const table = (pos: Awaited<ReturnType<typeof setUpSellingTill>>['pos'], tableLabel: string, quantity = 3) => {
  const order = pos.orders.create({ channel: 'DINE_IN', tableLabel, guests: 2 });
  return pos.orders.addLine(order.id, { ...RICE, quantity });
};

describe('Splitting and joining bills', () => {
  it('splits one of three off, keeps the kitchen ticket, and both bills are paid on their own', async () => {
    const till = await setUpSellingTill();
    const { pos, cloud } = till;
    till.cloud.serviceCharge = { basisPoints: 1000, channels: ['DINE_IN'] };
    await pos.pullMenu();
    pos.shifts.open(0);
    let order = table(pos, 'T5');
    await pos.orders.setLineDiscount(order.id, order.lines[0]!.id, 10000, MANAGER);
    await pos.orders.setOrderDiscount(order.id, { type: 'PERCENT', basisPoints: 1000 }, MANAGER);
    order = pos.orders.sendToKitchen(order.id);
    pos.orders.setTicketStatus(order.kitchenTickets[0]!.id, 'PREPARING');

    const split = pos.orders.splitBill(order.id, [{ lineId: order.lines[0]!.id, quantity: 1 }]);
    expect(split.created).toMatchObject({ status: 'SENT_TO_KITCHEN', tableLabel: 'T5', note: `Split from ${order.receiptNo}`, orderDiscount: { basisPoints: 1000 }, serviceCharge: { basisPoints: 1000 } });
    expect(live(split.order).map((l) => [l.quantity, l.lineDiscountMinor])).toEqual([[2, 6667]]);
    expect(live(split.created).map((l) => [l.quantity, l.lineDiscountMinor])).toEqual([[1, 3333]]);
    // Nothing is lost or added: the two bills make the old total (a cent of rounding at most per bill).
    expect(Math.abs(split.order.totalMinor + split.created.totalMinor - order.totalMinor)).toBeLessThanOrEqual(2);
    // The kitchen sees both parts, in the state they were in, under the same number.
    const tickets = pos.orders.kitchenTickets();
    expect(tickets.map((t) => [t.number, t.status, t.lines.map((l) => l.quantity)])).toEqual([[1, 'PREPARING', [2]], [1, 'PREPARING', [1]]]);

    for (const o of [split.order, split.created]) await pos.pay(o.id, { method: 'CASH', tenderedMinor: 1_000_000 });
    await pos.pushOutbox();
    for (const o of [split.order, split.created]) {
      const sent = cloud.orders.get(o.id)!;
      expect(sent.status).toBe('PAID');
      expect(calculateOrder(SRI_LANKA_PACK, orderTaxInput(sent) as OrderInput)).toMatchObject({ totalMinor: sent.totalMinor, taxMinor: sent.taxMinor });
    }
    pos.close();
  });

  it('joins two tables on one bill and closes the other', async () => {
    const { pos, cloud } = await setUpSellingTill();
    pos.shifts.open(0);
    const a = table(pos, 'T1', 1);
    const b = table(pos, 'T2', 2);
    pos.orders.sendToKitchen(b.id);
    const joined = pos.orders.joinBill(a.id, b.id);
    expect(joined).toMatchObject({ totalMinor: 405000, guests: 4, status: 'SENT_TO_KITCHEN' });
    expect(pos.orders.get(b.id)).toMatchObject({ status: 'VOIDED', totalMinor: 0, voidReason: `Joined to ${a.receiptNo}`, lines: [] });
    // The food being cooked now belongs to the joined bill; no cancel ticket is made.
    expect(pos.orders.kitchenTickets()).toMatchObject([{ kind: 'NEW', orderId: a.id, tableLabel: 'T1', lines: [{ quantity: 2 }] }]);
    expect(pos.orders.listOpen().map((o) => o.id)).toEqual([a.id]);
    // The first item was never sent; it still can be.
    expect(pos.orders.sendToKitchen(a.id).kitchenTickets).toHaveLength(2);
    await pos.pushOutbox();
    expect(cloud.orders.get(b.id)!.status).toBe('VOIDED');
    pos.close();
  });

  it('refuses what would lose money or items, and changes nothing', async () => {
    const { pos } = await setUpSellingTill();
    pos.shifts.open(0);
    const a = table(pos, 'T1', 2);
    const b = table(pos, 'T2', 1);
    const line = a.lines[0]!.id;
    expect(() => pos.orders.splitBill(a.id, [])).toThrow('Choose the items');
    expect(() => pos.orders.splitBill(a.id, [{ lineId: line, quantity: 2 }])).toThrow('Leave at least one item');
    expect(() => pos.orders.splitBill(a.id, [{ lineId: line, quantity: 3 }])).toThrow('Choose 1 to 2');
    expect(() => pos.orders.splitBill(a.id, [{ lineId: line, quantity: 1 }, { lineId: line, quantity: 1 }])).toThrow('chosen twice');
    expect(() => pos.orders.joinBill(a.id, a.id)).toThrow('another bill');
    await pos.pay(a.id, { method: 'CASH', tenderedMinor: 100000 });
    expect(() => pos.orders.splitBill(a.id, [{ lineId: line, quantity: 1 }])).toThrow('partly paid');
    expect(() => pos.orders.joinBill(b.id, a.id)).toThrow('partly paid');
    const takeaway = pos.orders.create({ channel: 'TAKEAWAY' });
    pos.orders.addLine(takeaway.id, RICE);
    expect(() => pos.orders.joinBill(b.id, takeaway.id)).toThrow('same kind');
    expect(pos.orders.listOpen()).toHaveLength(3);
    expect(pos.orders.get(a.id).lines).toHaveLength(1);
    pos.close();
  });
});

import { orderTaxInput } from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { receiptDoc, shiftDoc } from '../printing/receipt.js';
import { RECEIPT_HEADER, setUpSellingTill } from '../test-helpers.js';

const setUp = async (basisPoints?: number, channels: ('DINE_IN' | 'TAKEAWAY' | 'DELIVERY')[] = ['DINE_IN']) => {
  const till = await setUpSellingTill();
  if (basisPoints !== undefined) {
    till.cloud.serviceCharge = { basisPoints, channels };
    await till.pos.pullMenu();
  }
  return till;
};
const receipt = (order: Parameters<typeof receiptDoc>[0]) =>
  receiptDoc(order, { header: RECEIPT_HEADER, currencyCode: 'LKR', taxName: 'VAT', notice: [], cashierName: 'Nimal', timeZone: 'Asia/Colombo', copy: false }).parts;
/** Fried rice with egg, 1,350.00 incl. VAT. */
const RICE = { productId: 'p-fried-rice', quantity: 2, modifierIds: ['mod-egg'] };

describe('Service charge on the till', () => {
  it('adds 10% to a dine-in order, and shows it on the receipt, the shift report and in the cloud copy', async () => {
    const { pos, cloud } = await setUp(1000);
    pos.shifts.open(0);
    let order = pos.orders.create({ channel: 'DINE_IN', tableLabel: 'T5' });
    expect(order).toMatchObject({ totalMinor: 0, serviceCharge: { basisPoints: 1000, totalMinor: 0 } });
    order = pos.orders.addLine(order.id, RICE);
    // 2,700.00 + 270.00 = 2,970.00; tax = 2,970 x 18/118 = 453.0508 -> 453.05
    expect(order).toMatchObject({ totalMinor: 297000, taxMinor: 45305, netMinor: 251695, serviceCharge: { basisPoints: 1000, totalMinor: 27000 } });
    // The item keeps its own price; the charge is not hidden in it.
    expect(order.lines[0]!.totalMinor).toBe(270000);

    const paid = await pos.pay(order.id, { method: 'CASH', tenderedMinor: 300000 });
    expect(paid.order).toMatchObject({ status: 'PAID', payments: [{ amountMinor: 297000, changeMinor: 3000 }] });
    const parts = receipt(paid.order);
    expect(parts).toContainEqual({ kind: 'row', left: 'Service charge 10%', right: '270.00' });
    expect(parts).toContainEqual({ kind: 'row', left: 'TOTAL LKR (incl. VAT)', right: '2,970.00', bold: true });

    const shift = pos.shifts.current()!;
    expect(shift.totals).toMatchObject({ salesMinor: 297000, serviceChargeMinor: 27000, expectedCashMinor: 297000 });
    expect(shiftDoc(shift, { header: RECEIPT_HEADER, currencyCode: 'LKR', timeZone: 'Asia/Colombo', tillCode: 'T1' }).parts).toContainEqual({ kind: 'row', left: 'Of which service charge', right: '270.00' });

    await pos.pushOutbox();
    const sent = cloud.orders.get(order.id)!;
    expect(calculateOrder(SRI_LANKA_PACK, orderTaxInput(sent) as OrderInput)).toMatchObject({ totalMinor: sent.totalMinor, taxMinor: sent.taxMinor, netMinor: sent.netMinor });

    // A refund gives the service charge back too.
    const refunded = await pos.orders.refund(order.id, 'Wrong order', { staffId: 'staff0000002', pin: '1357' });
    expect(refunded.payments.at(-1)!.amountMinor).toBe(-297000);
    pos.close();
  });

  it.each([
    ['0%', 0],
    ['an older cloud that sends no setting', undefined],
  ])('adds nothing with %s', async (_name, basisPoints) => {
    const { pos } = await setUp(basisPoints);
    pos.shifts.open(0);
    let order = pos.orders.create({ channel: 'DINE_IN' });
    order = pos.orders.addLine(order.id, RICE);
    expect(order).toMatchObject({ totalMinor: 270000, serviceCharge: null });
    expect(JSON.stringify(receipt(order))).not.toContain('Service charge');
    expect(JSON.stringify(shiftDoc(pos.shifts.current()!, { header: RECEIPT_HEADER, currencyCode: 'LKR', timeZone: 'Asia/Colombo', tillCode: 'T1' }))).not.toContain('service charge');
    pos.close();
  });

  it('is only for the kinds of order the branch chose, also when the order changes kind', async () => {
    const { pos } = await setUp(1000);
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, RICE);
    expect(order).toMatchObject({ totalMinor: 270000, serviceCharge: null });
    order = pos.orders.updateDetails(order.id, { channel: 'DINE_IN', tableLabel: 'T1' });
    expect(order.totalMinor).toBe(297000);
    order = pos.orders.updateDetails(order.id, { channel: 'TAKEAWAY' });
    expect(order).toMatchObject({ totalMinor: 270000, serviceCharge: null });
    pos.close();
  });

  it('a new rate is for new orders; a table already open keeps its rate', async () => {
    const { pos, cloud } = await setUp(1000);
    const open = pos.orders.create({ channel: 'DINE_IN', tableLabel: 'T1' });
    pos.orders.addLine(open.id, RICE);
    cloud.serviceCharge = { basisPoints: 0, channels: ['DINE_IN'] };
    await pos.pullMenu();
    expect(pos.orders.addLine(open.id, RICE).serviceCharge).toMatchObject({ basisPoints: 1000, totalMinor: 54000 });
    const next = pos.orders.create({ channel: 'DINE_IN', tableLabel: 'T2' });
    expect(pos.orders.addLine(next.id, RICE).serviceCharge).toBeNull();
    pos.close();
  });

  it('is worked out after discounts, and works offline', async () => {
    const { pos, cloud } = await setUp(1000);
    cloud.mode = 'offline';
    let order = pos.orders.create({ channel: 'DINE_IN' });
    order = pos.orders.addLine(order.id, RICE);
    order = await pos.orders.setOrderDiscount(order.id, { type: 'PERCENT', basisPoints: 1000 });
    // 2,700.00 - 270.00 = 2,430.00; service 243.00
    expect(order).toMatchObject({ discountMinor: 27000, totalMinor: 267300, serviceCharge: { totalMinor: 24300 } });
    pos.close();
  });
});

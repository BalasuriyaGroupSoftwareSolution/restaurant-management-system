import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { orderTaxInput, type PosOrder } from '@dineflow/shared-types';
import type { PromotionDefinition } from '@dineflow/promotion-core';
import { POS_TAX_PACKS } from './tax-packs.js';
import { RECEIPT_HEADER, setUpSellingTill } from '../test-helpers.js';
import { receiptDoc } from '../printing/receipt.js';

const promo = (p: Partial<PromotionDefinition> & Pick<PromotionDefinition, 'id' | 'reward'>): PromotionDefinition => ({
  version: 1,
  name: p.id,
  type: 'PERCENTAGE',
  priority: 0,
  stacking: 'COMBINE',
  ...p,
});

const FREE_TEA: PromotionDefinition = promo({
  id: 'promo-tea',
  name: 'Free tea with 2 biryani',
  type: 'FREE_PRODUCT',
  reward: { kind: 'BUY_GET', buy: [{ productId: 'p-biryani' }], buyQuantity: 2, get: [{ productId: 'p-tea', variantId: 'v-tea-small' }], getQuantity: 1, percentBp: 10_000, addAutomatically: true, maxPerOrder: 1 },
});
const TEN_OFF: PromotionDefinition = promo({ id: 'promo-10', name: '10% off', reward: { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000 } });

/** The cloud's tax check: the same tax engine on what the till sent must give the till's totals. */
const cloudTotals = (order: PosOrder) => calculateOrder(POS_TAX_PACKS.get('LK')!, orderTaxInput(order) as OrderInput);

async function tillWith(...promotions: PromotionDefinition[]) {
  const t = await setUpSellingTill();
  t.cloud.promotions = promotions;
  await t.pos.pullMenu();
  return t;
}

describe('Automatic promotions on the till', () => {
  it('adds the free item by itself, takes it away when the order no longer qualifies, and keeps tax right', async () => {
    const { pos } = await tillWith(FREE_TEA);
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 2 });
    const tea = order.lines.find((l) => l.rewardOf === 'promo-tea');
    expect(tea).toMatchObject({ productId: 'p-tea', variantId: 'v-tea-small', quantity: 1, unitPriceMinor: 25000, promoDiscountMinor: 25000 });
    // 2 x 1,800.00 + tea 250.00 free = 3,600.00
    expect(order.totalMinor).toBe(360000);
    expect(order.discountMinor).toBe(25000);
    expect(order.promotions?.applied).toEqual([expect.objectContaining({ promotionId: 'promo-tea', discountMinor: 25000, freeUnits: 1 })]);
    expect(cloudTotals(order)).toMatchObject({ totalMinor: order.totalMinor, taxMinor: order.taxMinor });

    // The free item cannot be changed by hand.
    expect(() => pos.orders.updateLine(order.id, tea!.id, { quantity: 3 })).toThrow(/free from a promotion/);
    await expect(pos.orders.voidLine(order.id, tea!.id, 'no')).rejects.toThrow(/free from a promotion/);

    // One biryani: the tea goes.
    order = pos.orders.updateLine(order.id, order.lines[0]!.id, { quantity: 1 });
    expect(order.lines.filter((l) => l.rewardOf)).toHaveLength(0);
    expect(order.totalMinor).toBe(180000);
    pos.close();
  });

  it('voids a free item already sent to the kitchen when the promotion stops applying', async () => {
    const { pos } = await tillWith(FREE_TEA);
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 2 });
    order = pos.orders.sendToKitchen(order.id);
    order = await pos.orders.voidLine(order.id, order.lines[0]!.id, 'customer changed mind', { staffId: 'staff0000002', pin: '1357' });
    const tea = order.lines.find((l) => l.rewardOf);
    expect(tea).toMatchObject({ voidReason: 'Promotion no longer applies' });
    expect(tea?.voidedAt).not.toBeNull();
    expect(order.kitchenTickets.filter((t) => t.kind === 'CANCEL').flatMap((t) => t.lineIds)).toContain(tea!.id);
    expect(order.totalMinor).toBe(0);
    pos.close();
  });

  it('adds a promotion order discount to a manual one, and the tax engine works out tax on the result', async () => {
    const { pos } = await tillWith(TEN_OFF);
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 2 });
    expect(order.totalMinor).toBe(324000); // 3,600 less 10%
    order = await pos.orders.setOrderDiscount(order.id, { type: 'PERCENT', basisPoints: 500 });
    // 10% promotion (360.00) + 5% manual (180.00) = 540.00 off 3,600.00
    expect(order.discountMinor).toBe(54000);
    expect(order.totalMinor).toBe(306000);
    // 3,060 incl. 18% VAT: 3,060 x 18 / 118 = 466.78
    expect(order.taxMinor).toBe(46678);
    expect(cloudTotals(order)).toMatchObject({ totalMinor: 306000, taxMinor: 46678 });
    pos.close();
  });

  it('pauses promotions after 24 hours without a fresh list from the cloud, while selling goes on', async () => {
    const { pos, cloud, clock } = await tillWith(FREE_TEA, TEN_OFF);
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 2 });
    expect(order.promotions?.applied).toHaveLength(2);

    cloud.mode = 'offline';
    clock.now += 25 * 60 * 60 * 1000;
    expect(pos.promotionStatus()).toMatchObject({ paused: 'STALE', count: 2 });
    order = pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 1 });
    expect(order.promotions).toMatchObject({ paused: 'STALE', applied: [] });
    expect(order.lines.filter((l) => l.rewardOf && !l.voidedAt)).toHaveLength(0);
    expect(order.totalMinor).toBe(2 * 180000 + 120000);

    // Back online: a fresh list switches them on again at the next change.
    cloud.mode = 'ok';
    await pos.pullMenu();
    expect(pos.promotionStatus().paused).toBeNull();
    order = pos.orders.updateDetails(order.id, { channel: 'TAKEAWAY', note: 'x' });
    expect(order.promotions?.applied).toHaveLength(2);
    pos.close();
  });

  it('lets staff with discount rights take a promotion off an order, and put it back', async () => {
    const { pos } = await tillWith(FREE_TEA, TEN_OFF);
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 2 });
    order = await pos.orders.removePromotion(order.id, 'promo-tea');
    expect(order.promotions?.applied.map((a) => a.promotionId)).toEqual(['promo-10']);
    expect(order.promotions?.excluded).toEqual([expect.objectContaining({ promotionId: 'promo-tea', by: 'staff0000001' })]);
    expect(order.promotions?.skipped).toEqual([expect.objectContaining({ promotionId: 'promo-tea', reason: 'REMOVED_BY_MANAGER' })]);
    expect(order.lines.filter((l) => l.rewardOf)).toHaveLength(0);
    order = pos.orders.restorePromotion(order.id, 'promo-tea');
    expect(order.promotions?.applied).toHaveLength(2);
    expect(order.lines.filter((l) => l.rewardOf)).toHaveLength(1);
    pos.close();
  });

  it('applies a coupon promotion only when its code is on the order', async () => {
    const { pos } = await tillWith(promo({ id: 'promo-coupon', couponCode: 'TEA50', reward: { kind: 'DISCOUNT', scope: 'ITEMS', targets: [{ categoryId: 'cat-drinks' }], percentBp: 5000 } }));
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-tea', variantId: 'v-tea-large', quantity: 2 });
    expect(order.promotions?.applied).toHaveLength(0);
    expect(() => pos.orders.setCouponCodes(order.id, ['bad code!'])).toThrow(/not a coupon code/);
    order = pos.orders.setCouponCodes(order.id, [' tea50 ']);
    expect(order.promotions?.couponCodes).toEqual(['TEA50']);
    expect(order.promotions?.applied[0]).toMatchObject({ discountMinor: 35000, couponCode: 'TEA50' });
    expect(order.totalMinor).toBe(35000);
    pos.close();
  });

  it('applies a customer-group promotion offline, using the groups the cloud sent with the customer', async () => {
    const { pos, cloud } = await tillWith(promo({ id: 'promo-regulars', name: 'Regulars 10% off', type: 'SEGMENT', segments: ['REGULAR'], reward: { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000 } }));
    const { customer } = await pos.saveCustomer({ name: 'Saman Perera', phone: '077 123 4567' });
    // The cloud works out the groups from paid orders and sends them with the customer.
    cloud.editCustomer('0771234567', { paidOrders: 3, segments: ['REGULAR'] });
    await pos.pullMenu();
    cloud.mode = 'offline';
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-tea', variantId: 'v-tea-large', quantity: 2 });
    expect(order.promotions?.applied).toHaveLength(0); // walk-in: not in the group
    order = pos.orders.updateDetails(order.id, { channel: 'TAKEAWAY', customerId: customer.id });
    expect(order.promotions?.applied[0]).toMatchObject({ promotionId: 'promo-regulars', discountMinor: 7000 });
    expect(order.totalMinor).toBe(63000);

    // Left the group in the cloud: the next pull takes the offer away.
    cloud.mode = 'online';
    cloud.editCustomer('0771234567', { paidOrders: 3, segments: [] });
    await pos.pullMenu();
    order = pos.orders.addLine(order.id, { productId: 'p-tea', variantId: 'v-tea-large', quantity: 1 });
    expect(order.promotions?.applied).toHaveLength(0);
    pos.close();
  });

  it('counts its own uses since the last pull against a promotion limit', async () => {
    const limited = { ...TEN_OFF, maxRedemptions: 2 };
    const { pos, cloud } = await tillWith(limited);
    cloud.promotionUsage = { 'promo-10': { total: 1, discountMinor: 18000 } };
    await pos.pullMenu();
    pos.shifts.open(0);
    let first = pos.orders.create({ channel: 'TAKEAWAY' });
    first = pos.orders.addLine(first.id, { productId: 'p-biryani', quantity: 1 });
    expect(first.promotions?.applied).toHaveLength(1);
    await pos.orders.pay(first.id, { method: 'CASH', tenderedMinor: first.totalMinor });

    let second = pos.orders.create({ channel: 'TAKEAWAY' });
    second = pos.orders.addLine(second.id, { productId: 'p-biryani', quantity: 1 });
    expect(second.promotions?.applied).toHaveLength(0);
    expect(second.promotions?.skipped).toEqual([expect.objectContaining({ promotionId: 'promo-10', reason: 'LIMIT_REACHED' })]);
    pos.close();
  });

  it('sends the promotions with the order so the cloud can check them', async () => {
    const { pos, cloud } = await tillWith(FREE_TEA);
    pos.shifts.open(0);
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 2 });
    await pos.orders.pay(order.id, { method: 'CASH', tenderedMinor: order.totalMinor });
    await pos.pushOutbox();
    const sent = cloud.orders.get(order.id)!;
    expect(sent.status).toBe('PAID');
    expect(sent.promotions).toMatchObject({ date: '2026-12-04', time: '10:30', weekday: 5, totalDiscountMinor: 25000, paused: null });
    expect(sent.lines.find((l) => l.rewardOf)).toMatchObject({ rewardOf: 'promo-tea', promoDiscountMinor: 25000 });

    // The receipt names the promotion and the saving.
    const doc = receiptDoc(sent, { header: RECEIPT_HEADER, currencyCode: 'LKR', taxName: 'VAT', notice: [], cashierName: 'Nimal', timeZone: 'Asia/Colombo', copy: false });
    const rows = doc.parts.map((x) => ('left' in x ? `${x.left}|${x.right}` : 'text' in x ? x.text : ''));
    expect(rows).toContain('   FREE - Free tea with 2 biryani');
    expect(rows).toContain('Free tea with 2 biryani|-250.00');
    expect(rows).toContain('You saved|250.00');
    expect(rows.some((r) => r.startsWith('Discount|'))).toBe(false);
    pos.close();
  });
});

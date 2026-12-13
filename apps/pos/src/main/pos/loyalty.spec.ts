import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { orderTaxInput, type PosOrder } from '@dineflow/shared-types';
import type { PromotionDefinition } from '@dineflow/promotion-core';
import { POS_TAX_PACKS } from './tax-packs.js';
import { RECEIPT_HEADER, setUpSellingTill } from '../test-helpers.js';
import { receiptDoc } from '../printing/receipt.js';

const cloudTotals = (order: PosOrder) => calculateOrder(POS_TAX_PACKS.get('LK')!, orderTaxInput(order) as OrderInput);

const WELCOME: PromotionDefinition = {
  id: 'promo-welcome',
  version: 1,
  name: 'Welcome 10%',
  type: 'COUPON',
  priority: 0,
  stacking: 'COMBINE',
  uniqueCoupons: true,
  reward: { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000 },
};
const RULES = { enabled: true, spendPerPointMinor: 10000, pointValueMinor: 100, minRedeemPoints: 100, maxRedeemBp: 5000 };

describe('Unique coupon codes on the till', () => {
  it('works offline: a code applies once, then says used; an expired or unknown code does not apply', async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.promotions = [WELCOME];
    cloud.coupons = {
      'HELLO-AAAAAA': { promotionId: 'promo-welcome', customerId: null, expiresOn: null, maxUses: 1, uses: 0 },
      'HELLO-OLD111': { promotionId: 'promo-welcome', customerId: null, expiresOn: '2026-11-30', maxUses: 1, uses: 0 },
    };
    await pos.pullMenu();
    cloud.mode = 'offline';
    pos.shifts.open(0);

    let first = pos.orders.create({ channel: 'TAKEAWAY' });
    first = pos.orders.addLine(first.id, { productId: 'p-biryani', quantity: 1 });
    first = pos.orders.setCouponCodes(first.id, ['hello-aaaaaa']);
    expect(first.promotions?.applied[0]).toMatchObject({ promotionId: 'promo-welcome', discountMinor: 18000, couponCode: 'HELLO-AAAAAA' });
    expect(cloudTotals(first)).toMatchObject({ totalMinor: first.totalMinor });
    await pos.orders.pay(first.id, { method: 'CASH', tenderedMinor: first.totalMinor });

    let second = pos.orders.create({ channel: 'TAKEAWAY' });
    second = pos.orders.addLine(second.id, { productId: 'p-biryani', quantity: 1 });
    second = pos.orders.setCouponCodes(second.id, ['HELLO-AAAAAA']);
    expect(second.promotions?.applied).toHaveLength(0);
    expect(second.promotions?.skipped).toEqual([expect.objectContaining({ promotionId: 'promo-welcome', reason: 'COUPON_USED' })]);

    second = pos.orders.setCouponCodes(second.id, ['HELLO-OLD111']);
    expect(second.promotions?.skipped).toEqual([expect.objectContaining({ reason: 'COUPON_EXPIRED' })]);
    second = pos.orders.setCouponCodes(second.id, ['HELLO-NOPE99']);
    expect(second.promotions?.skipped).toEqual([expect.objectContaining({ reason: 'COUPON_NEEDED' })]);
    pos.close();
  });
});

describe('Loyalty points on the till', () => {
  async function tillWithPoints(points: number) {
    const t = await setUpSellingTill();
    t.cloud.loyalty = RULES;
    const { customer } = await t.pos.saveCustomer({ name: 'Nadeesha Silva', phone: '077 333 4455' });
    t.cloud.editCustomer('0773334455', { loyaltyPoints: points, loyaltyTier: 'GOLD' });
    await t.pos.pullMenu();
    t.pos.shifts.open(0);
    return { ...t, customer };
  }

  it('uses points as an order discount through the tax engine, within the balance and the order share', async () => {
    const { pos, cloud, customer, clock } = await tillWithPoints(500);
    let order = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 }); // 1,800.00
    expect(pos.orders.loyaltyStatus(order.id)).toMatchObject({ canUse: true, points: 500, tier: 'GOLD', maxPoints: 500, minRedeemPoints: 100 });

    expect(() => pos.orders.usePoints(order.id, 50)).toThrow(/At least 100 points/);
    expect(() => pos.orders.usePoints(order.id, 600)).toThrow(/At most 500 points/);
    order = pos.orders.usePoints(order.id, 200);
    expect(order.loyalty).toEqual({ customerId: customer.id, points: 200, pointValueMinor: 100, amountMinor: 20000 });
    expect(order.totalMinor).toBe(160000);
    expect(cloudTotals(order)).toMatchObject({ totalMinor: order.totalMinor, taxMinor: order.taxMinor });

    await pos.orders.pay(order.id, { method: 'CASH', tenderedMinor: order.totalMinor });
    clock.now += 60_000;
    await pos.pushOutbox();
    const sent = cloud.orders.get(order.id)!;
    expect(sent.loyalty).toMatchObject({ points: 200, amountMinor: 20000 });
    const doc = receiptDoc(sent, { header: RECEIPT_HEADER, currencyCode: 'LKR', taxName: 'VAT', notice: [], cashierName: 'Nimal', timeZone: 'Asia/Colombo', copy: false });
    const rows = doc.parts.map((x) => ('left' in x ? `${x.left}|${x.right}` : ''));
    expect(rows).toContain('Points used (200)|-200.00');
    expect(rows.some((r) => r.startsWith('Discount|'))).toBe(false);

    // Until the cloud sends a new balance, this till takes off what it used.
    let next = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    next = pos.orders.addLine(next.id, { productId: 'p-biryani', quantity: 1 });
    expect(pos.orders.loyaltyStatus(next.id).points).toBe(300);
    // The cloud counted the order and sends 300 (plus 16 earned): not taken off twice.
    cloud.editCustomer('0773334455', { loyaltyPoints: 316 });
    clock.now += 60_000;
    await pos.pullMenu();
    expect(pos.orders.loyaltyStatus(next.id).points).toBe(316);
    pos.close();
  });

  it('rewards catalogue: a free item needs the item on the order and enough points; it is checked again when the order changes', async () => {
    const { pos, cloud, customer, clock } = await tillWithPoints(500);
    cloud.loyalty = {
      ...RULES,
      rewards: [
        { id: 'rw-tea', name: 'Free fried rice', kind: 'FREE_ITEM', pointsCost: 150, productId: 'p-fried-rice', amountMinor: null, branchIds: [], tierKeys: [] },
        { id: 'rw-1000', name: 'LKR 1,000 off', kind: 'AMOUNT_OFF', pointsCost: 900, productId: null, amountMinor: 100000, branchIds: [], tierKeys: [] },
        { id: 'rw-vip', name: 'VIP only', kind: 'AMOUNT_OFF', pointsCost: 100, productId: null, amountMinor: 5000, branchIds: [], tierKeys: ['VIP'] },
      ],
    };
    clock.now += 60_000;
    await pos.pullMenu();
    let order = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    let rewards = pos.orders.loyaltyStatus(order.id).rewards!;
    // The VIP reward is not for a GOLD customer.
    expect(rewards.map((r) => r.id)).toEqual(['rw-tea', 'rw-1000']);
    expect(rewards[0]).toMatchObject({ usable: false, reason: 'Add the free item to the order first' });
    expect(rewards[1]).toMatchObject({ usable: false, reason: 'Needs 900 points' });
    expect(() => pos.orders.useReward(order.id, 'rw-tea')).toThrow(/Add the free item/);

    order = pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 2 });
    const tea = order.lines.find((l) => l.productId === 'p-fried-rice')!;
    rewards = pos.orders.loyaltyStatus(order.id).rewards!;
    expect(rewards[0]).toMatchObject({ usable: true, valueMinor: tea.unitPriceMinor });
    order = pos.orders.useReward(order.id, 'rw-tea');
    expect(order.loyalty).toEqual({ customerId: customer.id, points: 150, pointValueMinor: 100, amountMinor: tea.unitPriceMinor, rewardId: 'rw-tea', rewardName: 'Free fried rice' });
    expect(cloudTotals(order)).toMatchObject({ totalMinor: order.totalMinor, taxMinor: order.taxMinor });

    // The fried rice is taken off the order: the reward goes too.
    order = await pos.orders.voidLine(order.id, tea.id, 'Customer changed mind');
    expect(order.loyalty).toBeNull();
    pos.close();
  });

  it('takes points off when the customer leaves the order, and lowers them when the order gets smaller', async () => {
    const { pos, customer } = await tillWithPoints(2000);
    let order = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 2 }); // 3,600.00: half is 1,800 points
    order = pos.orders.usePoints(order.id, 1500);
    expect(order.loyalty?.points).toBe(1500);
    order = pos.orders.updateLine(order.id, order.lines[0]!.id, { quantity: 1 }); // half of 1,800.00
    expect(order.loyalty).toMatchObject({ points: 900, amountMinor: 90000 });
    expect(order.totalMinor).toBe(90000);
    order = pos.orders.updateDetails(order.id, { channel: 'TAKEAWAY', customerId: null });
    expect(order.loyalty).toBeNull();
    expect(order.totalMinor).toBe(180000);
    pos.close();
  });

  it('cannot use points while the till is out of touch, or for a customer with none', async () => {
    const { pos, customer, clock } = await tillWithPoints(500);
    const { customer: other } = await pos.saveCustomer({ name: 'Kasun', phone: '077 999 8888' });
    let order = pos.orders.create({ channel: 'TAKEAWAY', customerId: other.id });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    expect(pos.orders.loyaltyStatus(order.id)).toMatchObject({ canUse: false, reason: 'This customer has no points yet' });
    expect(() => pos.orders.usePoints(order.id, 100)).toThrow(/no points yet/);

    order = pos.orders.updateDetails(order.id, { channel: 'TAKEAWAY', customerId: customer.id });
    clock.now += 25 * 60 * 60 * 1000;
    expect(pos.orders.loyaltyStatus(order.id)).toMatchObject({ canUse: false, reason: expect.stringContaining('has not reached the cloud') });
    pos.close();
  });

  it('offline: points used on a sale not sent yet stay taken off, even after a pull of an older balance', async () => {
    const { pos, cloud, customer, clock } = await tillWithPoints(500);
    cloud.mode = 'offline';
    let order = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    order = pos.orders.usePoints(order.id, 400);
    await pos.orders.pay(order.id, { method: 'CASH', tenderedMinor: order.totalMinor });

    // Back online: the customer list comes before the sale is sent. The cloud still says 500.
    cloud.mode = 'ok';
    clock.now += 60_000;
    await pos.pullMenu();
    let next = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    next = pos.orders.addLine(next.id, { productId: 'p-biryani', quantity: 1 });
    expect(pos.orders.loyaltyStatus(next.id)).toMatchObject({ points: 100, maxPoints: 100 });
    expect(() => pos.orders.usePoints(next.id, 200)).toThrow(/At most 100 points/);
    pos.close();
  });

  it('when the cloud switches loyalty off or cancels a code, an open order loses them at its next change', async () => {
    const { pos, cloud, customer } = await tillWithPoints(500);
    cloud.promotions = [WELCOME];
    cloud.coupons = { 'HELLO-BBBBBB': { promotionId: 'promo-welcome', customerId: null, expiresOn: null, maxUses: 1, uses: 0 } };
    await pos.pullMenu();
    let order = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 2 });
    order = pos.orders.setCouponCodes(order.id, ['HELLO-BBBBBB']);
    order = pos.orders.usePoints(order.id, 300);
    expect(order.promotions?.applied).toHaveLength(1);
    expect(order.loyalty?.points).toBe(300);

    cloud.loyalty = null;
    cloud.coupons = {}; // cancelled in the back office
    await pos.pullMenu();
    order = pos.orders.addLine(order.id, { productId: 'p-tea', variantId: 'v-tea-small', quantity: 1 });
    expect(order.loyalty).toBeNull();
    expect(order.promotions?.applied).toHaveLength(0);
    expect(cloudTotals(order)).toMatchObject({ totalMinor: order.totalMinor });
    pos.close();
  });

  it('a loyalty-members-only promotion applies to a customer with points', async () => {
    const t = await setUpSellingTill();
    t.cloud.promotions = [{ ...WELCOME, id: 'promo-members', name: 'Members 10%', type: 'CUSTOMER', uniqueCoupons: false, loyaltyMembersOnly: true }];
    await t.pos.pullMenu();
    const { customer } = await t.pos.saveCustomer({ name: 'Nadeesha Silva', phone: '077 333 4455' });
    let order = t.pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    order = t.pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    expect(order.promotions?.applied).toHaveLength(0);
    t.cloud.editCustomer('0773334455', { loyaltyPoints: 0 });
    await t.pos.pullMenu();
    order = t.pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    expect(order.promotions?.applied[0]).toMatchObject({ promotionId: 'promo-members' });
    t.pos.close();
  });
  it('tier benefit: a promotion for Gold applies only once the customer is Gold, offline from the cached tier', async () => {
    const t = await setUpSellingTill();
    t.cloud.promotions = [{ ...WELCOME, id: 'promo-gold', name: 'Gold 10%', type: 'CUSTOMER', uniqueCoupons: false, loyaltyTiers: ['GOLD'] }];
    await t.pos.pullMenu();
    const { customer } = await t.pos.saveCustomer({ name: 'Nadeesha Silva', phone: '077 333 4455' });
    t.cloud.editCustomer('0773334455', { loyaltyPoints: 50, loyaltyTier: 'SILVER' });
    await t.pos.pullMenu();
    let order = t.pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    order = t.pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    expect(order.promotions?.applied).toHaveLength(0);
    t.cloud.editCustomer('0773334455', { loyaltyTier: 'GOLD' });
    await t.pos.pullMenu();
    order = t.pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    expect(order.promotions?.applied[0]).toMatchObject({ promotionId: 'promo-gold' });
    t.pos.close();
  });
});

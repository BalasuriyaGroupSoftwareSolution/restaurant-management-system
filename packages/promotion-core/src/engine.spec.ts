import { describe, expect, it } from 'vitest';
import { calculateOrder } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { evaluatePromotions, rewardPriceKey } from './engine.js';
import { promotionProblems } from './validate.js';
import { localMoment, scheduleProblem } from './window.js';
import type { PromotionContext, PromotionDefinition, PromotionLine, PromotionReward } from './types.js';

// Menu (prices in cents): LKR 1,200.00 = 120000.
const BURGER = {
  productId: 'burger',
  categoryId: 'mains',
  unitPriceMinor: 120000,
};
const RICE = { productId: 'rice', categoryId: 'rice', unitPriceMinor: 135000 };
const SOUP = { productId: 'soup', categoryId: 'soups', unitPriceMinor: 60000 };
const KOTTU = {
  productId: 'kottu',
  categoryId: 'mains',
  unitPriceMinor: 110000,
};
const DRINK = {
  productId: 'drink',
  categoryId: 'drinks',
  unitPriceMinor: 30000,
};
const FRIES = {
  productId: 'fries',
  categoryId: 'sides',
  unitPriceMinor: 60000,
};
const TEA = { productId: 'tea', categoryId: 'drinks', unitPriceMinor: 25000 };
const COFFEE = {
  productId: 'coffee',
  categoryId: 'drinks',
  unitPriceMinor: 40000,
};

let n = 0;
const line = (item: Omit<PromotionLine, 'id' | 'quantity'>, quantity = 1, extra: Partial<PromotionLine> = {}): PromotionLine => ({ id: `l${++n}`, quantity, ...item, ...extra });

// Friday 11 December 2026, lunch time, branch b1.
const CTX: PromotionContext = {
  date: '2026-12-11',
  time: '12:30',
  weekday: 5,
  branchId: 'b1',
};

const promo = (id: string, reward: PromotionReward, more: Partial<PromotionDefinition> = {}): PromotionDefinition => ({
  id,
  version: 1,
  name: id,
  type: 'PERCENTAGE',
  priority: 0,
  stacking: 'COMBINE',
  reward,
  ...more,
});
const itemsOff = (targets: { productId?: string; categoryId?: string }[], percentBp: number | null, amountMinor: number | null = null, minQuantity: number | null = null): PromotionReward => ({
  kind: 'DISCOUNT',
  scope: 'ITEMS',
  targets,
  percentBp,
  amountMinor,
  minQuantity,
});
const orderOff = (percentBp: number | null, amountMinor: number | null = null): PromotionReward => ({
  kind: 'DISCOUNT',
  scope: 'ORDER',
  targets: [],
  percentBp,
  amountMinor,
});
const discountOf = (r: ReturnType<typeof evaluatePromotions>, l: PromotionLine) => r.lineDiscounts[l.id] ?? 0;

describe('Examples from the brief', () => {
  const bogo = promo(
    'A-bogo',
    {
      kind: 'BUY_GET',
      buy: [{ productId: 'burger' }],
      buyQuantity: 1,
      get: [],
      getQuantity: 1,
      percentBp: 10_000,
    },
    { type: 'BOGO', name: 'Burger BOGO' },
  );

  it('A: buy one Chicken Burger, get another free', () => {
    const two = line(BURGER, 2);
    const r = evaluatePromotions([bogo], [two], CTX);
    expect(discountOf(r, two)).toBe(120000);
    expect(r.applied).toEqual([
      expect.objectContaining({
        promotionId: 'A-bogo',
        name: 'Burger BOGO',
        discountMinor: 120000,
        freeUnits: 1,
        times: 1,
      }),
    ]);
    // One burger: nothing free. Three: still one free. Four: two free.
    expect(evaluatePromotions([bogo], [line(BURGER, 1)], CTX).applied).toEqual([]);
    expect(evaluatePromotions([bogo], [line(BURGER, 3)], CTX).totalDiscountMinor).toBe(120000);
    expect(evaluatePromotions([bogo], [line(BURGER, 4)], CTX).totalDiscountMinor).toBe(240000);
  });

  const freeSoup = promo(
    'B-soup',
    {
      kind: 'BUY_GET',
      buy: [{ productId: 'rice' }],
      buyQuantity: 2,
      get: [{ productId: 'soup' }],
      getQuantity: 1,
      percentBp: 10_000,
      addAutomatically: true,
    },
    { type: 'FREE_PRODUCT', name: 'Free soup with 2 rice' },
  );
  const prices = { [rewardPriceKey('soup')]: SOUP.unitPriceMinor };

  it('B: buy two Chicken Fried Rice, get a Vegetable Soup free, added by the till', () => {
    const rice = line(RICE, 2);
    // No soup yet: the engine asks the till to add one.
    let r = evaluatePromotions([freeSoup], [rice], CTX, prices);
    expect(r.rewardLines).toEqual([
      {
        promotionId: 'B-soup',
        productId: 'soup',
        variantId: null,
        quantity: 1,
      },
    ]);
    expect(r.totalDiscountMinor).toBe(0);
    // The till added it: now it is free and nothing more is asked.
    const soup = line(SOUP, 1, { rewardOf: 'B-soup' });
    r = evaluatePromotions([freeSoup], [rice, soup], CTX, prices);
    expect(discountOf(r, soup)).toBe(60000);
    expect(r.rewardLines).toEqual([]);
    // Running it again gives exactly the same answer (no second free soup).
    expect(evaluatePromotions([freeSoup], [rice, soup], CTX, prices)).toEqual(r);
    // One rice taken off: the free soup must go.
    r = evaluatePromotions([freeSoup], [{ ...rice, quantity: 1 }, soup], CTX, prices);
    expect(r.rewardLines).toEqual([
      {
        promotionId: 'B-soup',
        productId: 'soup',
        variantId: null,
        quantity: 0,
      },
    ]);
    expect(r.totalDiscountMinor).toBe(0);
  });

  it('B: a soup the customer ordered themselves is made free instead of adding another', () => {
    const rice = line(RICE, 2);
    const soup = line(SOUP, 1);
    const r = evaluatePromotions([freeSoup], [rice, soup], CTX, prices);
    expect(discountOf(r, soup)).toBe(60000);
    expect(r.rewardLines).toEqual([]);
  });

  it('C: Chicken Kottu + Soft Drink + Fries combo for LKR 1,650 instead of LKR 2,000', () => {
    const combo = promo(
      'C-combo',
      {
        kind: 'COMBO',
        components: [
          { targets: [{ productId: 'kottu' }], quantity: 1 },
          { targets: [{ categoryId: 'drinks' }], quantity: 1 },
          { targets: [{ productId: 'fries' }], quantity: 1 },
        ],
        priceMinor: 165000,
      },
      { type: 'COMBO' },
    );
    const kottu = line(KOTTU);
    const drink = line(DRINK);
    const fries = line(FRIES);
    const r = evaluatePromotions([combo], [kottu, drink, fries], CTX);
    expect(r.totalDiscountMinor).toBe(35000);
    expect(discountOf(r, kottu) + discountOf(r, drink) + discountOf(r, fries)).toBe(35000);
    // Split by price: 1,100 : 300 : 600.
    expect([discountOf(r, kottu), discountOf(r, drink), discountOf(r, fries)]).toEqual([19250, 5250, 10500]);
    // An extra on the kottu is still charged.
    const cheese = line(KOTTU, 1, {
      unitPriceMinor: 130000,
      baseUnitPriceMinor: 110000,
    });
    expect(evaluatePromotions([combo], [cheese, drink, fries], CTX).totalDiscountMinor).toBe(35000);
    // Missing the fries: no combo.
    expect(evaluatePromotions([combo], [kottu, drink], CTX).skipped).toEqual([{ promotionId: 'C-combo', reason: 'ITEMS_MISSING' }]);
  });

  it('D: 10% off selected beverages', () => {
    const p = promo('D-drinks', itemsOff([{ categoryId: 'drinks' }], 1000), {
      type: 'CATEGORY',
    });
    const tea = line(TEA, 2);
    const coffee = line(COFFEE);
    const burger = line(BURGER);
    const r = evaluatePromotions([p], [tea, coffee, burger], CTX);
    expect(r.lineDiscounts).toEqual({ [tea.id]: 5000, [coffee.id]: 4000 });
  });

  it('E: a chosen customer gets 15% off their favourite product', () => {
    const p = promo('E-saman', itemsOff([{ productId: 'kottu' }], 1500), {
      type: 'CUSTOMER',
      customerIds: ['saman'],
    });
    const kottu = line(KOTTU);
    const customer = (id: string) => ({
      id,
      segments: [],
      previousOrders: 4,
      loyaltyMember: false,
    });
    expect(evaluatePromotions([p], [kottu], CTX).skipped).toEqual([{ promotionId: 'E-saman', reason: 'CUSTOMER_NEEDED' }]);
    expect(evaluatePromotions([p], [kottu], { ...CTX, customer: customer('nimal') }).skipped).toEqual([{ promotionId: 'E-saman', reason: 'NOT_THIS_CUSTOMER' }]);
    expect(evaluatePromotions([p], [kottu], { ...CTX, customer: customer('saman') }).lineDiscounts).toEqual({ [kottu.id]: 16500 });
  });

  it('F: spend LKR 5,000, get LKR 500 off', () => {
    const p = promo('F-spend', orderOff(null, 50000), {
      type: 'MIN_ORDER',
      minOrderMinor: 500000,
    });
    const short = [line(BURGER, 4), line({ ...TEA, unitPriceMinor: 19900 })]; // 4,800 + 199 = 4,999
    expect(evaluatePromotions([p], short, CTX).skipped).toEqual([{ promotionId: 'F-spend', reason: 'BELOW_MINIMUM' }]);
    const enough = [line(BURGER, 4), line({ ...TEA, unitPriceMinor: 20000 })];
    const r = evaluatePromotions([p], enough, CTX);
    expect(r).toMatchObject({
      orderDiscountMinor: 50000,
      totalDiscountMinor: 50000,
      lineDiscounts: {},
    });
  });
});

describe('The tax engine stays in charge', () => {
  it('feeds discounts to calculateOrder, which charges VAT on the price after the discount', () => {
    const bogo = promo('bogo', {
      kind: 'BUY_GET',
      buy: [{ productId: 'burger' }],
      buyQuantity: 1,
      get: [],
      getQuantity: 1,
      percentBp: 10_000,
    });
    const spend = promo('spend', orderOff(null, 10000), {
      minOrderMinor: 100000,
    });
    const burgers = line(BURGER, 2);
    const tea = line(TEA);
    const r = evaluatePromotions([bogo, spend], [burgers, tea], CTX);
    const tax = calculateOrder(SRI_LANKA_PACK, {
      date: CTX.date,
      lines: [burgers, tea].map((l) => ({
        id: l.id,
        quantity: l.quantity,
        unitPriceMinor: l.unitPriceMinor,
        priceMode: 'INCLUSIVE',
        taxCategory: 'STANDARD',
        lineDiscountMinor: r.lineDiscounts[l.id] ?? 0,
      })),
      orderDiscount: { type: 'AMOUNT', amountMinor: r.orderDiscountMinor },
    });
    // 2 x 1,200 + 250 = 2,650; less 1,200 free burger and 100 off = 1,350.00, VAT 18/118 of that.
    expect(tax.totalMinor).toBe(135000);
    expect(tax.discountMinor).toBe(130000);
    expect(tax.taxMinor).toBe(Math.floor((135000 * 18 * 2 + 118) / (118 * 2)));
  });
});

describe('Every promotion type', () => {
  it('fixed amount off each item, and never below zero', () => {
    const p = promo('fixed', itemsOff([{ productId: 'tea' }], null, 30000), {
      type: 'FIXED_AMOUNT',
    });
    const tea = line(TEA, 2);
    expect(evaluatePromotions([p], [tea], CTX).lineDiscounts).toEqual({
      [tea.id]: 50000,
    });
  });

  it('product discount on one size only', () => {
    const p = promo('large', itemsOff([{ productId: 'tea' }], 2000), {
      type: 'PRODUCT',
    });
    (p.reward as { targets: { productId: string; variantId?: string }[] }).targets[0]!.variantId = 'large';
    const small = line(TEA, 1, { variantId: 'small' });
    const large = line({ ...TEA, unitPriceMinor: 35000 }, 1, {
      variantId: 'large',
    });
    expect(evaluatePromotions([p], [small, large], CTX).lineDiscounts).toEqual({
      [large.id]: 7000,
    });
  });

  it('quantity discount: 3 or more teas, 20% off each', () => {
    const p = promo('qty', itemsOff([{ productId: 'tea' }], 2000, null, 3), {
      type: 'QUANTITY',
    });
    expect(evaluatePromotions([p], [line(TEA, 2)], CTX).applied).toEqual([]);
    const a = line(TEA, 2);
    const b = line(TEA, 1);
    expect(evaluatePromotions([p], [a, b], CTX).lineDiscounts).toEqual({
      [a.id]: 10000,
      [b.id]: 5000,
    });
  });

  it('buy 2 get the 3rd at half price, and buy X get Y free across items (cheapest is the reward)', () => {
    const half = promo(
      'half',
      {
        kind: 'BUY_GET',
        buy: [{ categoryId: 'mains' }],
        buyQuantity: 2,
        get: [],
        getQuantity: 1,
        percentBp: 5000,
      },
      { type: 'BUY_X_GET_Y_DISCOUNT' },
    );
    const burger = line(BURGER, 2);
    const kottu = line(KOTTU);
    const r = evaluatePromotions([half], [burger, kottu], CTX);
    expect(r.lineDiscounts).toEqual({ [kottu.id]: 55000 });

    const price = promo(
      'price',
      {
        kind: 'BUY_GET',
        buy: [{ productId: 'rice' }],
        buyQuantity: 1,
        get: [{ categoryId: 'drinks' }],
        getQuantity: 1,
        priceMinor: 10000,
      },
      { type: 'BUY_X_GET_Y_DISCOUNT' },
    );
    const rice = line(RICE);
    const coffee = line(COFFEE);
    expect(evaluatePromotions([price], [rice, coffee], CTX).lineDiscounts).toEqual({ [coffee.id]: 30000 });

    const twoForOne = promo(
      'x-y',
      {
        kind: 'BUY_GET',
        buy: [{ categoryId: 'drinks' }],
        buyQuantity: 2,
        get: [],
        getQuantity: 1,
        percentBp: 10_000,
        maxPerOrder: 1,
      },
      { type: 'BUY_X_GET_Y_FREE' },
    );
    const teas = line(TEA, 3);
    const coffees = line(COFFEE, 3);
    // Pays for the dearest (2 coffees), the cheapest left (a tea) is free; only once per order.
    expect(evaluatePromotions([twoForOne], [teas, coffees], CTX).lineDiscounts).toEqual({ [teas.id]: 25000 });
  });

  it('time-based (happy hour, also past midnight) and day-of-week', () => {
    const happy = promo('happy', itemsOff([{ categoryId: 'drinks' }], 5000), {
      type: 'TIME',
      startTime: '15:00',
      endTime: '18:00',
    });
    const tea = line(TEA);
    expect(evaluatePromotions([happy], [tea], CTX).skipped[0]?.reason).toBe('NOT_THIS_TIME');
    expect(evaluatePromotions([happy], [tea], { ...CTX, time: '15:00' }).totalDiscountMinor).toBe(12500);
    expect(evaluatePromotions([happy], [tea], { ...CTX, time: '18:00' }).skipped[0]?.reason).toBe('NOT_THIS_TIME');
    const late = { ...happy, startTime: '22:00', endTime: '02:00' };
    expect(scheduleProblem(late, { ...CTX, time: '23:30' })).toBeNull();
    expect(scheduleProblem(late, { ...CTX, time: '01:59' })).toBeNull();
    expect(scheduleProblem(late, { ...CTX, time: '02:00' })).toBe('NOT_THIS_TIME');

    const weekend = promo('weekend', itemsOff([{ categoryId: 'drinks' }], 1000), { type: 'DAY_OF_WEEK', days: [0, 6] });
    expect(evaluatePromotions([weekend], [tea], CTX).skipped[0]?.reason).toBe('NOT_THIS_DAY');
    expect(
      evaluatePromotions([weekend], [tea], {
        ...CTX,
        date: '2026-12-12',
        weekday: 6,
      }).totalDiscountMinor,
    ).toBe(2500);
  });

  it('dates and branches: never applied outside its own dates, even from an old cache', () => {
    const p = promo('dec', orderOff(1000), {
      startsOn: '2026-12-01',
      endsOn: '2026-12-10',
      branchIds: ['b1'],
    });
    const tea = line(TEA);
    expect(evaluatePromotions([p], [tea], CTX).skipped[0]?.reason).toBe('ENDED');
    expect(evaluatePromotions([p], [tea], { ...CTX, date: '2026-11-30' }).skipped[0]?.reason).toBe('NOT_STARTED');
    expect(evaluatePromotions([p], [tea], { ...CTX, date: '2026-12-10' }).totalDiscountMinor).toBe(2500);
    expect(
      evaluatePromotions([p], [tea], {
        ...CTX,
        date: '2026-12-10',
        branchId: 'b2',
      }).skipped[0]?.reason,
    ).toBe('NOT_THIS_BRANCH');
  });

  it('customer group, first purchase and loyalty member promotions', () => {
    const tea = line(TEA);
    const who = (segments: string[], previousOrders: number, loyaltyMember: boolean) => ({
      ...CTX,
      customer: { id: 'c1', segments, previousOrders, loyaltyMember },
    });
    const vip = promo('vip', orderOff(1000), {
      type: 'SEGMENT',
      segments: ['VIP'],
    });
    expect(evaluatePromotions([vip], [tea], who(['REGULAR'], 3, false)).skipped[0]?.reason).toBe('NOT_THIS_CUSTOMER');
    expect(evaluatePromotions([vip], [tea], who(['VIP'], 3, false)).totalDiscountMinor).toBe(2500);
    const first = promo('first', orderOff(2000), {
      type: 'FIRST_PURCHASE',
      firstPurchaseOnly: true,
    });
    expect(evaluatePromotions([first], [tea], who([], 1, false)).skipped[0]?.reason).toBe('NOT_FIRST_PURCHASE');
    expect(evaluatePromotions([first], [tea], who([], 0, false)).totalDiscountMinor).toBe(5000);
    const loyal = promo('loyal', orderOff(500), {
      type: 'LOYALTY_MEMBER',
      loyaltyMembersOnly: true,
    });
    expect(evaluatePromotions([loyal], [tea], who([], 5, false)).skipped[0]?.reason).toBe('NOT_LOYALTY_MEMBER');
    expect(evaluatePromotions([loyal], [tea], who([], 5, true)).totalDiscountMinor).toBe(1250);
    // Tier benefit: only customers in the named tiers (any letter case on the customer).
    const gold = promo('gold', orderOff(1000), { type: 'LOYALTY_MEMBER', loyaltyTiers: ['GOLD'] });
    expect(evaluatePromotions([gold], [tea], { ...CTX, customer: null }).skipped[0]?.reason).toBe('CUSTOMER_NEEDED');
    expect(evaluatePromotions([gold], [tea], { ...CTX, customer: { id: 'c1', segments: [], previousOrders: 1, loyaltyMember: true, loyaltyTier: 'SILVER' } }).skipped[0]?.reason).toBe('NOT_THIS_TIER');
    expect(evaluatePromotions([gold], [tea], { ...CTX, customer: { id: 'c1', segments: [], previousOrders: 1, loyaltyMember: true, loyaltyTier: 'gold' } }).totalDiscountMinor).toBe(2500);
  });

  it('coupon promotions need the code (any letter case)', () => {
    const p = promo('coupon', orderOff(1000), {
      type: 'COUPON',
      couponCode: 'XMAS10',
    });
    const tea = line(TEA);
    expect(evaluatePromotions([p], [tea], CTX).skipped[0]?.reason).toBe('COUPON_NEEDED');
    const r = evaluatePromotions([p], [tea], {
      ...CTX,
      couponCodes: [' xmas10 '],
    });
    expect(r.applied[0]).toMatchObject({
      couponCode: 'XMAS10',
      discountMinor: 2500,
    });
  });

  it('unique coupon codes: each code has its own expiry, customer and use limit', () => {
    const p = promo('unique', orderOff(1000), { type: 'COUPON', uniqueCoupons: true });
    const tea = line(TEA);
    const coupons = {
      'TEA-AAAA': { promotionId: 'unique', customerId: null, expiresOn: null, maxUses: 1, uses: 0 },
      'TEA-USED': { promotionId: 'unique', customerId: null, expiresOn: null, maxUses: 1, uses: 1 },
      'TEA-OLD1': { promotionId: 'unique', customerId: null, expiresOn: '2026-12-03', maxUses: 1, uses: 0 },
      'TEA-SAMN': { promotionId: 'unique', customerId: 'saman', expiresOn: null, maxUses: 2, uses: 1 },
      'OTHER-01': { promotionId: 'another', customerId: null, expiresOn: null, maxUses: 1, uses: 0 },
    };
    const run = (codes: string[], customer: PromotionContext['customer'] = null) => evaluatePromotions([p], [tea], { ...CTX, couponCodes: codes, coupons, customer });
    expect(run([]).skipped[0]?.reason).toBe('COUPON_NEEDED');
    expect(run(['OTHER-01']).skipped[0]?.reason).toBe('COUPON_NEEDED'); // another promotion's code
    expect(run(['NOPE']).skipped[0]?.reason).toBe('COUPON_NEEDED');
    expect(run(['tea-used']).skipped[0]?.reason).toBe('COUPON_USED');
    expect(run(['TEA-OLD1']).skipped[0]?.reason).toBe('COUPON_EXPIRED'); // CTX date is 2026-12-11
    expect(run(['TEA-SAMN']).skipped[0]?.reason).toBe('CUSTOMER_NEEDED');
    expect(run(['TEA-SAMN'], { id: 'kamal', segments: [], previousOrders: 0, loyaltyMember: false }).skipped[0]?.reason).toBe('NOT_THIS_CUSTOMER');
    expect(run(['TEA-SAMN'], { id: 'saman', segments: [], previousOrders: 0, loyaltyMember: false }).applied[0]).toMatchObject({ couponCode: 'TEA-SAMN', discountMinor: 2500 });
    // A used code next to a good one: the good one is used, and named on the order.
    expect(run([' tea-aaaa', 'TEA-USED']).applied[0]).toMatchObject({ couponCode: 'TEA-AAAA', discountMinor: 2500 });
    expect(promotionProblems({ ...p, couponCode: 'TEA' })).toContain('Choose one shared coupon code or unique codes, not both');
  });
});

describe('Combining promotions', () => {
  const tea = () => line(TEA, 2);
  const tenOff = (id: string, more: Partial<PromotionDefinition> = {}) => promo(id, itemsOff([{ categoryId: 'drinks' }], 1000), more);
  const bogoTea = (id: string, more: Partial<PromotionDefinition> = {}) =>
    promo(
      id,
      {
        kind: 'BUY_GET',
        buy: [{ productId: 'tea' }],
        buyQuantity: 1,
        get: [],
        getQuantity: 1,
        percentBp: 10_000,
      },
      more,
    );

  it('combines promotions on different items, but never discounts the same unit twice', () => {
    const t = tea();
    const burger = line(BURGER);
    const burgerOff = promo('burger', itemsOff([{ productId: 'burger' }], 1000));
    const r = evaluatePromotions([tenOff('drinks'), burgerOff], [t, burger], CTX);
    expect(r.lineDiscounts).toEqual({ [t.id]: 5000, [burger.id]: 12000 });
    // BOGO goes first (higher priority) and uses both teas; the 10% has nothing left.
    const both = evaluatePromotions([tenOff('drinks'), bogoTea('bogo', { priority: 5 })], [t], CTX);
    expect(both.lineDiscounts).toEqual({ [t.id]: 25000 });
    expect(both.skipped).toEqual([{ promotionId: 'drinks', reason: 'ITEMS_MISSING' }]);
  });

  it('an exclusive promotion applies alone, or not at all if another came first', () => {
    const t = tea();
    const top = evaluatePromotions([tenOff('drinks'), promo('half', orderOff(5000), { stacking: 'EXCLUSIVE', priority: 9 })], [t], CTX);
    expect(top.applied.map((a) => a.promotionId)).toEqual(['half']);
    expect(top.skipped).toEqual([{ promotionId: 'drinks', reason: 'NOT_COMBINABLE' }]);
    const low = evaluatePromotions([tenOff('drinks', { priority: 9 }), promo('half', orderOff(5000), { stacking: 'EXCLUSIVE' })], [t], CTX);
    expect(low.applied.map((a) => a.promotionId)).toEqual(['drinks']);
    expect(low.skipped).toEqual([{ promotionId: 'half', reason: 'NOT_COMBINABLE' }]);
  });

  it('"best only" gives the single most valuable promotion', () => {
    const t = tea();
    const r = evaluatePromotions([tenOff('drinks', { stacking: 'BEST_ONLY', priority: 9 }), bogoTea('bogo'), promo('5', orderOff(500))], [t], CTX);
    expect(r.applied.map((a) => a.promotionId)).toEqual(['bogo']);
    expect(r.totalDiscountMinor).toBe(25000);
  });

  it('one promotion per product', () => {
    const t = tea();
    const coffee = line(COFFEE);
    const teaOnly = promo('tea5', itemsOff([{ productId: 'tea' }], 500, null, null), { priority: 9 });
    (teaOnly.reward as { targets: unknown[] }).targets = [{ productId: 'tea' }];
    const r = evaluatePromotions(
      [
        promo(
          'one',
          {
            kind: 'BUY_GET',
            buy: [{ categoryId: 'drinks' }],
            buyQuantity: 1,
            get: [],
            getQuantity: 1,
            percentBp: 10_000,
          },
          { stacking: 'ONE_PER_PRODUCT' },
        ),
        teaOnly,
      ],
      [{ ...t, quantity: 1 }, line(TEA, 1), coffee],
      CTX,
    );
    // tea5 touched tea first, so the one-per-product promotion may only use coffee, which is not enough for buy 1 get 1.
    expect(r.applied.map((a) => a.promotionId)).toEqual(['tea5']);
    expect(r.skipped).toEqual([{ promotionId: 'one', reason: 'ITEMS_MISSING' }]);
  });

  it('customer promotions go first, unless switched off', () => {
    const t = tea();
    const customer = {
      id: 'c1',
      segments: ['VIP'],
      previousOrders: 2,
      loyaltyMember: false,
    };
    const vip = tenOff('vip', { segments: ['VIP'], stacking: 'EXCLUSIVE' });
    const general = tenOff('general', { priority: 9, stacking: 'EXCLUSIVE' });
    expect(evaluatePromotions([general, vip], [t], { ...CTX, customer }).applied.map((a) => a.promotionId)).toEqual(['vip']);
    expect(
      evaluatePromotions([general, vip], [t], {
        ...CTX,
        customer,
        customerFirst: false,
      }).applied.map((a) => a.promotionId),
    ).toEqual(['general']);
  });

  it('a manager can take a promotion off the order', () => {
    const r = evaluatePromotions([tenOff('drinks')], [tea()], {
      ...CTX,
      excludedPromotionIds: ['drinks'],
    });
    expect(r.skipped).toEqual([{ promotionId: 'drinks', reason: 'REMOVED_BY_MANAGER' }]);
  });

  it('order discounts come after item discounts and never take the order below zero', () => {
    const t = line(TEA);
    const r = evaluatePromotions([tenOff('drinks'), promo('big', orderOff(null, 999999))], [t], CTX);
    expect(r).toMatchObject({
      lineDiscounts: { [t.id]: 2500 },
      orderDiscountMinor: 22500,
      totalDiscountMinor: 25000,
    });
  });
});

describe('Limits', () => {
  const tea = () => line(TEA);
  it('stops at the total and per-customer limits', () => {
    const p = promo('p', orderOff(1000), {
      maxRedemptions: 100,
      maxPerCustomer: 1,
      segments: ['VIP'],
    });
    const customer = {
      id: 'c1',
      segments: ['VIP'],
      previousOrders: 2,
      loyaltyMember: false,
    };
    expect(
      evaluatePromotions([p], [tea()], {
        ...CTX,
        customer,
        usage: { p: { total: 100, byCustomer: 0, discountMinor: 0 } },
      }).skipped[0]?.reason,
    ).toBe('LIMIT_REACHED');
    expect(
      evaluatePromotions([p], [tea()], {
        ...CTX,
        customer,
        usage: { p: { total: 5, byCustomer: 1, discountMinor: 0 } },
      }).skipped[0]?.reason,
    ).toBe('CUSTOMER_LIMIT_REACHED');
    expect(
      evaluatePromotions([p], [tea()], {
        ...CTX,
        customer,
        usage: { p: { total: 5, byCustomer: 0, discountMinor: 0 } },
      }).totalDiscountMinor,
    ).toBe(2500);
  });

  it('keeps within the budget: an order discount is cut to what is left, an item promotion over budget is not applied', () => {
    const order = promo('o', orderOff(5000), { budgetMinor: 100000 });
    expect(
      evaluatePromotions([order], [tea()], {
        ...CTX,
        usage: { o: { total: 9, byCustomer: 0, discountMinor: 99000 } },
      }).totalDiscountMinor,
    ).toBe(1000);
    expect(
      evaluatePromotions([order], [tea()], {
        ...CTX,
        usage: { o: { total: 9, byCustomer: 0, discountMinor: 100000 } },
      }).skipped[0]?.reason,
    ).toBe('BUDGET_USED');
    const items = promo('i', itemsOff([{ productId: 'tea' }], 5000), {
      budgetMinor: 100000,
    });
    expect(
      evaluatePromotions([items], [tea()], {
        ...CTX,
        usage: { i: { total: 9, byCustomer: 0, discountMinor: 99000 } },
      }).skipped[0]?.reason,
    ).toBe('BUDGET_USED');
  });
});

describe('Same input, same result', () => {
  it('does not depend on the order promotions arrive in', () => {
    const lines = [line(BURGER, 3), line(TEA, 4), line(KOTTU), line(DRINK, 2), line(FRIES)];
    const all = [
      promo(
        'bogo',
        {
          kind: 'BUY_GET',
          buy: [{ productId: 'burger' }],
          buyQuantity: 1,
          get: [],
          getQuantity: 1,
          percentBp: 10_000,
        },
        { priority: 3 },
      ),
      promo('drinks', itemsOff([{ categoryId: 'drinks' }], 1000)),
      promo(
        'combo',
        {
          kind: 'COMBO',
          components: [
            { targets: [{ productId: 'kottu' }], quantity: 1 },
            { targets: [{ categoryId: 'drinks' }], quantity: 1 },
            { targets: [{ productId: 'fries' }], quantity: 1 },
          ],
          priceMinor: 165000,
        },
        { priority: 3 },
      ),
      promo('spend', orderOff(null, 50000), { minOrderMinor: 500000 }),
      promo('same-priority-a', itemsOff([{ productId: 'tea' }], 2000)),
    ];
    const first = evaluatePromotions(all, lines, CTX);
    for (let k = 0; k < 20; k++) {
      const shuffled = [...all].sort((a, b) => ((a.id.charCodeAt(k % a.id.length) * (k + 7)) % 13) - ((b.id.charCodeAt(k % b.id.length) * (k + 7)) % 13));
      expect(evaluatePromotions(shuffled, lines, CTX)).toEqual(first);
    }
    expect(first.totalDiscountMinor).toBe(Object.values(first.lineDiscounts).reduce((a, b) => a + b, 0) + first.orderDiscountMinor);
  });

  it('never gives more discount than a line is worth', () => {
    let seed = 7;
    const rand = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    const all = [
      promo('a', itemsOff([{ categoryId: 'drinks' }], 9000), { priority: 1 }),
      promo('b', {
        kind: 'BUY_GET',
        buy: [{ categoryId: 'mains' }],
        buyQuantity: 1,
        get: [],
        getQuantity: 1,
        percentBp: 10_000,
      }),
      promo('c', itemsOff([{ productId: 'tea' }], null, 99999)),
      promo('d', orderOff(3000)),
    ];
    const menu = [BURGER, RICE, SOUP, KOTTU, DRINK, FRIES, TEA, COFFEE];
    for (let k = 0; k < 200; k++) {
      const lines = Array.from({ length: 1 + rand(6) }, () => line(menu[rand(menu.length)]!, 1 + rand(4)));
      const r = evaluatePromotions(all, lines, CTX);
      for (const l of lines) expect(r.lineDiscounts[l.id] ?? 0).toBeLessThanOrEqual(l.quantity * l.unitPriceMinor);
      const after = lines.reduce((s, l) => s + l.quantity * l.unitPriceMinor - (r.lineDiscounts[l.id] ?? 0), 0);
      expect(r.orderDiscountMinor).toBeLessThanOrEqual(after);
    }
  });
});

describe('Checks and time zones', () => {
  it('explains what is wrong with a promotion before it is saved', () => {
    expect(promotionProblems(promo('ok', orderOff(1000)))).toEqual([]);
    expect(
      promotionProblems({
        ...promo('bad', orderOff(0)),
        name: ' ',
        startsOn: '2026-12-10',
        endsOn: '2026-12-01',
        couponCode: 'x',
      }),
    ).toEqual([
      'Give the promotion a name',
      'The end date is before the start date',
      'Coupon code: 3 to 32 capital letters, digits or -',
      'Discount: the percentage must be more than 0 and at most 100',
    ]);
    expect(
      promotionProblems(
        promo('combo', {
          kind: 'COMBO',
          components: [{ targets: [{ productId: 'kottu' }], quantity: 1 }],
          priceMinor: 0,
        }),
      ),
    ).toEqual(['A combo needs at least two items', 'Combo price must be more than 0']);
    expect(
      promotionProblems(
        promo('auto', {
          kind: 'BUY_GET',
          buy: [{ categoryId: 'rice' }],
          buyQuantity: 2,
          get: [],
          getQuantity: 1,
          percentBp: 10_000,
          addAutomatically: true,
        }),
      ),
    ).toEqual(['To add the free item automatically, choose exactly one product to give']);
    expect(promotionProblems(promo('limit', orderOff(1000), { maxPerCustomer: 1 }))).toEqual([expect.stringMatching(/needs a customer rule/)]);
  });

  it("uses the branch's local time (Sri Lanka is UTC+5:30)", () => {
    expect(localMoment(new Date('2026-12-11T19:00:00Z'), 'Asia/Colombo')).toEqual({ date: '2026-12-12', time: '00:30', weekday: 6 });
  });
});

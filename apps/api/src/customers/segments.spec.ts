import { describe, expect, it } from 'vitest';
import { BUILT_IN_SEGMENTS, segmentMatches, segmentRuleProblems, type SegmentFigures, type SegmentRule } from './segments.js';

const NOW = new Date('2026-12-04T05:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const base: SegmentFigures = {
  orders: 0,
  totalSpendMinor: 0,
  averageOrderMinor: 0,
  discountedOrders: 0,
  lastPurchaseAt: null,
  orders30: 0,
  orders90: 0,
  orders365: 0,
  spend30Minor: 0,
  spend90Minor: 0,
  spend365Minor: 0,
  favouriteProductIds: [],
};
const fig = (f: Partial<SegmentFigures>): SegmentFigures => ({ ...base, ...f });
const rule = (key: string): SegmentRule => BUILT_IN_SEGMENTS.find((s) => s.key === key)!.rule;
const inGroup = (key: string, f: Partial<SegmentFigures>) => segmentMatches(rule(key), fig(f), NOW);

describe('built-in customer groups', () => {
  it('every starting rule is valid', () => {
    for (const s of BUILT_IN_SEGMENTS) expect(segmentRuleProblems(s.rule), s.key).toEqual([]);
  });

  it('NEW: one purchase in the last 30 days', () => {
    expect(inGroup('NEW', { orders: 1, lastPurchaseAt: daysAgo(3) })).toBe(true);
    expect(inGroup('NEW', { orders: 2, lastPurchaseAt: daysAgo(3) })).toBe(false);
    expect(inGroup('NEW', { orders: 1, lastPurchaseAt: daysAgo(40) })).toBe(false);
    expect(inGroup('NEW', {})).toBe(false); // no purchase yet
  });

  it('REGULAR counts only the last 90 days', () => {
    expect(inGroup('REGULAR', { orders: 10, orders90: 3 })).toBe(true);
    expect(inGroup('REGULAR', { orders: 10, orders90: 2 })).toBe(false);
  });

  it('VIP: LKR 50,000 in 90 days, exactly at the line counts', () => {
    expect(inGroup('VIP', { spend90Minor: 5_000_000 })).toBe(true);
    expect(inGroup('VIP', { spend90Minor: 4_999_999, totalSpendMinor: 9_000_000 })).toBe(false);
  });

  it('AT_RISK and INACTIVE depend on the days since the last visit', () => {
    expect(inGroup('AT_RISK', { orders: 4, lastPurchaseAt: daysAgo(60) })).toBe(true);
    expect(inGroup('AT_RISK', { orders: 4, lastPurchaseAt: daysAgo(10) })).toBe(false);
    expect(inGroup('AT_RISK', { orders: 4, lastPurchaseAt: daysAgo(200) })).toBe(false);
    expect(inGroup('INACTIVE', { orders: 4, lastPurchaseAt: daysAgo(200) })).toBe(true);
    expect(inGroup('INACTIVE', {})).toBe(false); // never bought: not "inactive"
  });

  it('DISCOUNT_ORIENTED: half or more of 3+ orders discounted', () => {
    expect(inGroup('DISCOUNT_ORIENTED', { orders: 4, discountedOrders: 2 })).toBe(true);
    expect(inGroup('DISCOUNT_ORIENTED', { orders: 4, discountedOrders: 1 })).toBe(false);
    expect(inGroup('DISCOUNT_ORIENTED', { orders: 2, discountedOrders: 2 })).toBe(false);
  });

  it('HIGH_SPENDING needs an average of LKR 5,000 over 2+ orders', () => {
    expect(inGroup('HIGH_SPENDING', { orders: 2, averageOrderMinor: 500_000 })).toBe(true);
    expect(inGroup('HIGH_SPENDING', { orders: 1, averageOrderMinor: 900_000 })).toBe(false);
  });
});

describe('custom group rules', () => {
  it('product groups use the customer’s favourite products', () => {
    const r: SegmentRule = { productIds: ['p-kottu'], minOrders: 2 };
    expect(segmentMatches(r, fig({ orders: 3, favouriteProductIds: ['p-rice', 'p-kottu'] }), NOW)).toBe(true);
    expect(segmentMatches(r, fig({ orders: 3, favouriteProductIds: ['p-rice'] }), NOW)).toBe(false);
  });

  it('refuses rules that cannot be saved', () => {
    expect(segmentRuleProblems({})).toContain('Set at least one condition');
    expect(segmentRuleProblems({ minOrders: -1 })).toContain('minOrders must be a whole number of 0 or more');
    expect(segmentRuleProblems({ minOrders: 1.5 })).toContain('minOrders must be a whole number of 0 or more');
    expect(segmentRuleProblems({ minOrders: 1, periodDays: 60 as 30 })).toContain('The period must be 30, 90 or 365 days, or all time');
    expect(segmentRuleProblems({ minOrders: 5, maxOrders: 2 })).toContain('Minimum orders is more than maximum orders');
    expect(segmentRuleProblems({ minDiscountedShareBp: 12_000 })).toContain('The discounted share cannot be more than 100%');
    expect(segmentRuleProblems({ minOrders: 1, hack: 1 } as SegmentRule)).toContain('Unknown condition hack');
  });

  it('the same figures always give the same answer', () => {
    const f = fig({ orders: 5, orders90: 5, spend90Minor: 6_000_000, lastPurchaseAt: daysAgo(1) });
    const keys = () => BUILT_IN_SEGMENTS.filter((s) => segmentMatches(s.rule, f, NOW)).map((s) => s.key);
    expect(keys()).toEqual(keys());
    expect(keys()).toEqual(['REGULAR', 'VIP']);
  });
});

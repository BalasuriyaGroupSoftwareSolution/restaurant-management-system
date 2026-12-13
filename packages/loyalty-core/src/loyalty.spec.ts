import { describe, expect, it } from 'vitest';
import {
  basePoints,
  birthdayYear,
  calculateEarn,
  daysFromBirthday,
  earnBase,
  expiryCutoff,
  pointsToExpire,
  ruleProblems,
  type EarnCustomer,
  type EarnOrder,
  type EarnSettings,
  type LoyaltyRule,
} from './index.js';

const settings: EarnSettings = { spendPerPointMinor: 10000, includeTax: true, excludeVoucherPaid: true, combine: 'HIGHEST', maxBonusPerOrder: null };
const order = (over: Partial<EarnOrder> = {}): EarnOrder => ({
  branchId: 'B1',
  businessDate: '2026-12-13',
  weekday: 0,
  totalMinor: 118000, // LKR 1,180 incl. 18% VAT
  taxMinor: 18000,
  voucherPaidMinor: 0,
  lines: [
    { productId: 'kottu', categoryId: 'mains', quantity: 2, totalMinor: 90000, voided: false },
    { productId: 'tea', categoryId: 'drinks', quantity: 1, totalMinor: 28000, voided: false },
  ],
  ...over,
});
const member = (over: Partial<EarnCustomer> = {}): EarnCustomer => ({ tierKey: null, tierEarnBp: 10000, birthday: null, firstPurchase: false, birthdayBonusTaken: false, ...over });
const rule = (over: Partial<LoyaltyRule>): LoyaltyRule => ({
  id: 'r',
  name: 'Rule',
  kind: 'FIXED_BONUS',
  active: true,
  multiplierBp: null,
  bonusPoints: 10,
  productIds: [],
  categoryIds: [],
  branchIds: [],
  tierKeys: [],
  startsOn: null,
  endsOn: null,
  days: [],
  windowDays: null,
  minSpendMinor: 0,
  ...over,
});

describe('earn base', () => {
  it('keeps today behaviour when tax is included: points on what was paid', () => {
    expect(earnBase(order(), settings)).toBe(118000);
  });
  it('takes tax out when the restaurant chooses', () => {
    expect(earnBase(order(), { ...settings, includeTax: false })).toBe(100000);
  });
  it('leaves out the part paid by a gift voucher, and only that part of the tax', () => {
    expect(earnBase(order({ voucherPaidMinor: 59000 }), settings)).toBe(59000);
    expect(earnBase(order({ voucherPaidMinor: 59000 }), { ...settings, includeTax: false })).toBe(50000);
    expect(earnBase(order({ voucherPaidMinor: 59000 }), { ...settings, excludeVoucherPaid: false })).toBe(118000);
  });
  it('never goes below zero', () => {
    expect(earnBase(order({ voucherPaidMinor: 200000 }), settings)).toBe(0);
    expect(earnBase(order({ totalMinor: 0, taxMinor: 0 }), settings)).toBe(0);
  });
  it('rounds points down and applies the tier rate', () => {
    expect(basePoints(118000, 10000)).toBe(11);
    expect(basePoints(118000, 10000, 15000)).toBe(16);
  });
});

describe('bonus rules', () => {
  it('double points weekend doubles the base points', () => {
    const r = calculateEarn(order(), member(), settings, [rule({ kind: 'MULTIPLIER', multiplierBp: 20000, bonusPoints: null, days: [0, 6] })]);
    expect(r.basePoints).toBe(11);
    expect(r.bonuses).toEqual([{ ruleId: 'r', name: 'Rule', points: 11 }]);
    expect(r.total).toBe(22);
  });
  it('a weekday-only rule does not apply on Sunday', () => {
    const r = calculateEarn(order(), member(), settings, [rule({ days: [1, 2, 3, 4, 5] })]);
    expect(r.total).toBe(11);
  });
  it('product bonus counts units of the item or its category, not voided lines', () => {
    const lines = [...order().lines, { productId: 'kottu', categoryId: 'mains', quantity: 1, totalMinor: 0, voided: true }];
    const r = calculateEarn(order({ lines }), member(), settings, [rule({ kind: 'PRODUCT_BONUS', bonusPoints: 5, categoryIds: ['mains'] })]);
    expect(r.bonuses[0]!.points).toBe(10);
  });
  it('birthday bonus within the window, once', () => {
    const b = rule({ kind: 'BIRTHDAY', bonusPoints: 50, windowDays: 3 });
    expect(calculateEarn(order(), member({ birthday: '12-15' }), settings, [b]).total).toBe(61);
    expect(calculateEarn(order(), member({ birthday: '12-20' }), settings, [b]).total).toBe(11);
    expect(calculateEarn(order(), member({ birthday: '12-15', birthdayBonusTaken: true }), settings, [b]).total).toBe(11);
  });
  it('birthday window crosses the new year and handles 29 February', () => {
    expect(daysFromBirthday('2026-12-30', '01-02')).toBe(3);
    expect(daysFromBirthday('2027-02-28', '02-29')).toBe(0);
    expect(birthdayYear('2026-12-30', '01-02')).toBe(2027);
    expect(birthdayYear('2026-06-01', '06-03')).toBe(2026);
  });
  it('first purchase bonus only on the first paid order', () => {
    const f = rule({ kind: 'FIRST_PURCHASE', bonusPoints: 100 });
    expect(calculateEarn(order(), member({ firstPurchase: true }), settings, [f]).total).toBe(111);
    expect(calculateEarn(order(), member(), settings, [f]).total).toBe(11);
  });
  it('respects dates, branches, tiers and minimum spend', () => {
    expect(calculateEarn(order(), member(), settings, [rule({ startsOn: '2026-12-14' })]).total).toBe(11);
    expect(calculateEarn(order(), member(), settings, [rule({ endsOn: '2026-12-12' })]).total).toBe(11);
    expect(calculateEarn(order(), member(), settings, [rule({ branchIds: ['B2'] })]).total).toBe(11);
    expect(calculateEarn(order(), member(), settings, [rule({ tierKeys: ['GOLD'] })]).total).toBe(11);
    expect(calculateEarn(order(), member({ tierKey: 'GOLD' }), settings, [rule({ tierKeys: ['GOLD'] })]).total).toBe(21);
    expect(calculateEarn(order(), member(), settings, [rule({ minSpendMinor: 200000 })]).total).toBe(11);
    expect(calculateEarn(order(), member(), settings, [rule({ active: false })]).total).toBe(11);
  });
  it('HIGHEST gives only the biggest bonus; ADD adds them; the cap applies last', () => {
    const rules = [rule({ id: 'a', name: 'A', bonusPoints: 10 }), rule({ id: 'b', name: 'B', bonusPoints: 30 })];
    const high = calculateEarn(order(), member(), settings, rules);
    expect(high.bonuses.map((b) => b.ruleId)).toEqual(['b']);
    expect(high.notGiven.map((b) => b.ruleId)).toEqual(['a']);
    const add = calculateEarn(order(), member(), { ...settings, combine: 'ADD' }, rules);
    expect(add.total).toBe(51);
    const capped = calculateEarn(order(), member(), { ...settings, combine: 'ADD', maxBonusPerOrder: 25 }, rules);
    expect(capped.total).toBe(36);
    expect(capped.bonuses).toEqual([{ ruleId: 'a', name: 'A', points: 10 }, { ruleId: 'b', name: 'B', points: 15 }]);
  });
});

describe('expiry', () => {
  it('expires only old points not yet used, oldest first', () => {
    expect(pointsToExpire({ creditsBeforeCutoff: 100, debitsEver: 30, balance: 150 })).toBe(70);
    expect(pointsToExpire({ creditsBeforeCutoff: 100, debitsEver: 130, balance: 50 })).toBe(0);
    expect(pointsToExpire({ creditsBeforeCutoff: 100, debitsEver: 0, balance: 40 })).toBe(40);
  });
  it('runs a second time without expiring again (the expiry itself counts as a debit)', () => {
    const first = pointsToExpire({ creditsBeforeCutoff: 100, debitsEver: 30, balance: 150 });
    expect(pointsToExpire({ creditsBeforeCutoff: 100, debitsEver: 30 + first, balance: 150 - first })).toBe(0);
  });
  it('works out the cut-off, keeping month ends valid', () => {
    expect(expiryCutoff('2026-12-13', 12)).toBe('2025-12-13');
    expect(expiryCutoff('2026-03-31', 1)).toBe('2026-02-28');
  });
});

describe('rule validation', () => {
  it('explains what is wrong in plain words', () => {
    expect(ruleProblems(rule({}))).toEqual([]);
    expect(ruleProblems(rule({ kind: 'MULTIPLIER', multiplierBp: 10000 }))).toContain('Points rate must be more than x1 and at most x10');
    expect(ruleProblems(rule({ kind: 'PRODUCT_BONUS' }))).toContain('Pick at least one item or category');
    expect(ruleProblems(rule({ startsOn: '2026-12-10', endsOn: '2026-12-01' }))).toContain('End date is before the start date');
  });
});

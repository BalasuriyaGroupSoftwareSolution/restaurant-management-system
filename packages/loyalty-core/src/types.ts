/**
 * Loyalty points maths. Pure: no database, no clock. Everything a decision
 * needs is passed in, so the cloud, the kiosk and online ordering all give the
 * same answer for the same order.
 */

/** Basis points: 10000 = x1, 20000 = x2. */
export type Bp = number;

/** How the restaurant counts the amount points are earned on. */
export interface EarnSettings {
  /** Spend this much (minor units) for 1 point. */
  spendPerPointMinor: number;
  /** Count VAT and other taxes in the amount (default false: points on the price before tax). */
  includeTax: boolean;
  /**
   * Leave out the part of the bill paid with a gift or corporate voucher
   * (default true: that money was paid earlier, or by a company).
   */
  excludeVoucherPaid: boolean;
  /** When several bonus rules match: give only the biggest, or add them up. */
  combine: 'HIGHEST' | 'ADD';
  /** Most bonus points one order can get from rules (null = no limit). */
  maxBonusPerOrder: number | null;
}

export const LoyaltyRuleKind = {
  /** Points x N on the whole order, e.g. double points weekend (multiplierBp 20000). */
  MULTIPLIER: 'MULTIPLIER',
  /** Extra points for each unit of some products or categories. */
  PRODUCT_BONUS: 'PRODUCT_BONUS',
  /** Extra points once, on an order near the customer's birthday. */
  BIRTHDAY: 'BIRTHDAY',
  /** Extra points on the customer's first paid order. */
  FIRST_PURCHASE: 'FIRST_PURCHASE',
  /** Extra points on every qualifying order, e.g. a special event day. */
  FIXED_BONUS: 'FIXED_BONUS',
} as const;
export type LoyaltyRuleKind = (typeof LoyaltyRuleKind)[keyof typeof LoyaltyRuleKind];

export interface LoyaltyRule {
  id: string;
  name: string;
  kind: LoyaltyRuleKind;
  active: boolean;
  /** MULTIPLIER only: 10001 to 100000 (x1.0001 to x10). */
  multiplierBp: Bp | null;
  /** Bonus kinds: points given (per unit for PRODUCT_BONUS). */
  bonusPoints: number | null;
  /** PRODUCT_BONUS: which products or categories count (either list may be empty, not both). */
  productIds: string[];
  categoryIds: string[];
  /** Empty = every branch. */
  branchIds: string[];
  /** Empty = every member; otherwise only members in these tiers. */
  tierKeys: string[];
  /** Business dates (YYYY-MM-DD), inclusive; null = open-ended. */
  startsOn: string | null;
  endsOn: string | null;
  /** 0 = Sunday ... 6 = Saturday; empty = every day. */
  days: number[];
  /** BIRTHDAY: days before or after the birthday that count (0 = the day itself). */
  windowDays: number | null;
  /** Spend at least this much (minor, on the earn base) for the rule to apply; 0 = any. */
  minSpendMinor: number;
}

/** One order line as loyalty needs it. */
export interface EarnLine {
  productId: string;
  categoryId: string | null;
  quantity: number;
  /** Line total after discounts, including tax. */
  totalMinor: number;
  voided: boolean;
}

/** Everything about one paid order that earning depends on. */
export interface EarnOrder {
  branchId: string;
  /** YYYY-MM-DD in the branch's time zone. */
  businessDate: string;
  /** 0 = Sunday ... 6 = Saturday. */
  weekday: number;
  /** After every discount, including points used. */
  totalMinor: number;
  taxMinor: number;
  /** Paid with gift, corporate or other stored-value vouchers. */
  voucherPaidMinor: number;
  lines: EarnLine[];
}

export interface EarnCustomer {
  tierKey: string | null;
  /** Tier rate, 10000 = x1. */
  tierEarnBp: Bp;
  /** MM-DD, or null when unknown. */
  birthday: string | null;
  /** True when this is the customer's first paid order. */
  firstPurchase: boolean;
  /** True when a birthday bonus was already given in this birthday's window. */
  birthdayBonusTaken: boolean;
}

export interface EarnBonus {
  ruleId: string;
  name: string;
  points: number;
}

export interface EarnResult {
  /** Amount points are earned on. */
  baseMinor: number;
  /** Points from the base rate times the tier rate. */
  basePoints: number;
  /** Bonuses that were given (after HIGHEST/ADD and the cap). */
  bonuses: EarnBonus[];
  /** Rules that matched but gave nothing because of HIGHEST or the cap. */
  notGiven: EarnBonus[];
  total: number;
}

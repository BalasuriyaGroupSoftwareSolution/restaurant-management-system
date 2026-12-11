/**
 * Customer groups (segments) and their rules. A rule is a set of conditions
 * on a customer's purchase figures; a customer is in the group when every
 * condition set holds. Pure functions, so the same figures always give the
 * same groups.
 */

export interface SegmentRule {
  /** Paid orders, counted over `periodDays` (or all time when null). */
  minOrders?: number | null;
  maxOrders?: number | null;
  /** Total paid, over `periodDays` (or all time). */
  minSpendMinor?: number | null;
  /** 30, 90 or 365 days; null for all time. */
  periodDays?: 30 | 90 | 365 | null;
  minAverageOrderMinor?: number | null;
  /** Last purchase within this many days. */
  lastVisitWithinDays?: number | null;
  /** No purchase for at least this many days. */
  noVisitForDays?: number | null;
  /** Share of paid orders that had a discount, in basis points (5000 = half). */
  minDiscountedShareBp?: number | null;
  /** Bought any of these products (among the customer's top 5). */
  productIds?: string[] | null;
}

export interface SegmentFigures {
  orders: number;
  totalSpendMinor: number;
  averageOrderMinor: number;
  discountedOrders: number;
  lastPurchaseAt: Date | null;
  orders30: number;
  orders90: number;
  orders365: number;
  spend30Minor: number;
  spend90Minor: number;
  spend365Minor: number;
  favouriteProductIds: string[];
}

const DAY = 86_400_000;

export function segmentMatches(rule: SegmentRule, f: SegmentFigures, now: Date): boolean {
  const period = rule.periodDays ?? null;
  const orders = period === 30 ? f.orders30 : period === 90 ? f.orders90 : period === 365 ? f.orders365 : f.orders;
  const spend = period === 30 ? f.spend30Minor : period === 90 ? f.spend90Minor : period === 365 ? f.spend365Minor : f.totalSpendMinor;
  const days = f.lastPurchaseAt ? (now.getTime() - f.lastPurchaseAt.getTime()) / DAY : null;
  const set = (v: number | null | undefined): v is number => v !== null && v !== undefined;
  if (set(rule.minOrders) && orders < rule.minOrders) return false;
  if (set(rule.maxOrders) && orders > rule.maxOrders) return false;
  if (set(rule.minSpendMinor) && spend < rule.minSpendMinor) return false;
  if (set(rule.minAverageOrderMinor) && (f.orders === 0 || f.averageOrderMinor < rule.minAverageOrderMinor)) return false;
  if (set(rule.lastVisitWithinDays) && (days === null || days > rule.lastVisitWithinDays)) return false;
  if (set(rule.noVisitForDays) && (days === null || days < rule.noVisitForDays)) return false;
  if (set(rule.minDiscountedShareBp) && (f.orders === 0 || (f.discountedOrders * 10_000) / f.orders < rule.minDiscountedShareBp)) return false;
  if (rule.productIds?.length && !rule.productIds.some((p) => f.favouriteProductIds.includes(p))) return false;
  return true;
}

/** Plain-English problems with a rule; empty when it can be saved. */
export function segmentRuleProblems(rule: SegmentRule): string[] {
  const out: string[] = [];
  const nums: (keyof SegmentRule)[] = ['minOrders', 'maxOrders', 'minSpendMinor', 'minAverageOrderMinor', 'lastVisitWithinDays', 'noVisitForDays', 'minDiscountedShareBp'];
  for (const k of nums) {
    const v = rule[k];
    if (v !== null && v !== undefined && (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0)) out.push(`${k} must be a whole number of 0 or more`);
  }
  if (rule.periodDays !== null && rule.periodDays !== undefined && ![30, 90, 365].includes(rule.periodDays)) out.push('The period must be 30, 90 or 365 days, or all time');
  if (rule.minDiscountedShareBp != null && rule.minDiscountedShareBp > 10_000) out.push('The discounted share cannot be more than 100%');
  if (rule.minOrders != null && rule.maxOrders != null && rule.minOrders > rule.maxOrders) out.push('Minimum orders is more than maximum orders');
  if (rule.productIds != null && (!Array.isArray(rule.productIds) || rule.productIds.length > 20 || rule.productIds.some((p) => typeof p !== 'string'))) out.push('Choose up to 20 products');
  const known = new Set<string>([...nums, 'periodDays', 'productIds']);
  for (const k of Object.keys(rule)) if (!known.has(k)) out.push(`Unknown condition ${k}`);
  if (!nums.some((k) => rule[k] != null) && !rule.productIds?.length) out.push('Set at least one condition');
  return out;
}

/** The groups every restaurant starts with. Money in minor units (LKR cents). A manager can change or switch them off. */
export const BUILT_IN_SEGMENTS: { key: string; name: string; description: string; rule: SegmentRule }[] = [
  { key: 'NEW', name: 'New', description: 'First purchase in the last 30 days, only one so far', rule: { minOrders: 1, maxOrders: 1, lastVisitWithinDays: 30 } },
  { key: 'REGULAR', name: 'Regular', description: '3 or more purchases in the last 90 days', rule: { minOrders: 3, periodDays: 90 } },
  { key: 'LOYAL', name: 'Loyal', description: '12 or more purchases in the last year', rule: { minOrders: 12, periodDays: 365 } },
  { key: 'VIP', name: 'VIP', description: 'Spent LKR 50,000 or more in the last 90 days', rule: { minSpendMinor: 5_000_000, periodDays: 90 } },
  { key: 'HIGH_SPENDING', name: 'High spending', description: 'Average order of LKR 5,000 or more', rule: { minAverageOrderMinor: 500_000, minOrders: 2 } },
  { key: 'AT_RISK', name: 'At risk', description: 'Came 3+ times, but not in the last 45 days', rule: { minOrders: 3, noVisitForDays: 45, lastVisitWithinDays: 120 } },
  { key: 'INACTIVE', name: 'Inactive', description: 'No purchase for 120 days or more', rule: { minOrders: 1, noVisitForDays: 120 } },
  { key: 'DISCOUNT_ORIENTED', name: 'Discount-oriented', description: 'Half or more of 3+ purchases had a discount', rule: { minOrders: 3, minDiscountedShareBp: 5000 } },
];

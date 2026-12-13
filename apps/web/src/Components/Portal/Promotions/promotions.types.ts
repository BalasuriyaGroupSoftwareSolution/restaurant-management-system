import type { AppliedPromotion, DiscountReward, PromotionReward, PromotionStatus, PromotionTarget, PromotionType, SkipReason, StackingPolicy } from '@dineflow/promotion-core';
import { money } from '../UI/format';

/** What the back office sends to create or change a promotion. */
export interface PromotionInput {
  name: string;
  description: string | null;
  type: PromotionType;
  priority: number;
  stacking: StackingPolicy;
  branchIds: string[];
  startsOn: string | null;
  endsOn: string | null;
  startTime: string | null;
  endTime: string | null;
  days: number[];
  minOrderMinor: number | null;
  customerIds: string[];
  segments: string[];
  firstPurchaseOnly: boolean;
  loyaltyMembersOnly: boolean;
  /** Tier benefits: only these loyalty tiers. */
  loyaltyTiers?: string[];
  couponCode: string | null;
  /** Needs one of its own issued codes (Coupons on the promotion page). */
  uniqueCoupons?: boolean;
  maxRedemptions: number | null;
  maxPerCustomer: number | null;
  budgetMinor: number | null;
  reward: PromotionReward;
}

export type PromotionState = PromotionStatus | 'EXPIRED' | 'SCHEDULED' | 'ARCHIVED';

export interface Promotion extends PromotionInput {
  id: string;
  version: number;
  status: PromotionStatus;
  state: PromotionState;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  archivedAt: string | null;
  usage: { redemptions: number; discountMinor: number };
}

export interface Names {
  products: Record<string, string>;
  variants: Record<string, string>;
  categories: Record<string, string>;
  branches: Record<string, string>;
  customers: Record<string, string>;
}

export interface PromotionDetail extends Promotion {
  revisions: { version: number; approvedBy: string | null; approvedAt: string }[];
  history: { action: string; at: string; staffMemberId: string | null; detail: Record<string, unknown> | null }[];
  names: Names;
}

export interface PromotionSummary {
  total: number;
  active: number;
  pendingApproval: number;
  drafts: number;
  expired: number;
  redemptions: number;
  discountMinor: number;
}

export interface PreviewResult {
  moment: { date: string; time: string; weekday: number; branchId: string; branchName: string };
  lines: { id: string; name: string; quantity: number; unitPriceMinor: number; free: boolean; grossMinor: number; discountMinor: number; totalMinor: number }[];
  applied: AppliedPromotion[];
  skipped: { promotionId: string; name: string; reason: SkipReason }[];
  totals: { grossMinor: number; discountMinor: number; taxMinor: number; totalMinor: number };
}

export const STATE_TEXT: Record<PromotionState, string> = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Waiting for approval',
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  ENDED: 'Ended',
  EXPIRED: 'Expired',
  SCHEDULED: 'Starts later',
  ARCHIVED: 'Archived',
};
export const STATE_TONE: Record<PromotionState, 'success' | 'warning' | 'neutral' | 'info' | 'danger'> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'warning',
  ACTIVE: 'success',
  PAUSED: 'info',
  ENDED: 'neutral',
  EXPIRED: 'neutral',
  SCHEDULED: 'info',
  ARCHIVED: 'neutral',
};

export const STACKING_TEXT: Record<StackingPolicy, string> = {
  COMBINE: 'Can combine with other promotions',
  EXCLUSIVE: 'Never combined: applies alone',
  BEST_ONLY: 'Only the best promotion for the customer applies',
  ONE_PER_PRODUCT: 'Combines, but only one promotion per product',
};

export const SKIP_TEXT: Record<SkipReason, string> = {
  NOT_THIS_BRANCH: 'Not for this branch',
  NOT_STARTED: 'Has not started yet',
  ENDED: 'Has ended',
  NOT_THIS_DAY: 'Not on this day',
  NOT_THIS_TIME: 'Not at this time',
  CUSTOMER_NEEDED: 'Needs a customer on the order',
  NOT_THIS_CUSTOMER: 'Not for this customer',
  NOT_FIRST_PURCHASE: 'Only for a first purchase',
  NOT_LOYALTY_MEMBER: 'Only for loyalty members',
  NOT_THIS_TIER: 'Only for another loyalty tier',
  COUPON_NEEDED: 'Needs the coupon code',
  COUPON_EXPIRED: 'The coupon code has expired',
  COUPON_USED: 'The coupon code was already used',
  LIMIT_REACHED: 'Used the maximum number of times',
  CUSTOMER_LIMIT_REACHED: 'This customer used it the maximum number of times',
  BUDGET_USED: 'Budget used up',
  BELOW_MINIMUM: 'Order is below the minimum spend',
  ITEMS_MISSING: 'The order does not have the right items',
  NOT_COMBINABLE: 'Cannot combine with a promotion already applied',
  REMOVED_BY_MANAGER: 'Taken off by a manager',
};

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * The 18 promotion types a manager picks from. Each one fills in a sensible
 * starting rule; every field can still be changed.
 */
export const TYPE_PRESETS: { type: PromotionType; label: string; hint: string; group: 'Discount' | 'Free items & combos' | 'Who and when' }[] = [
  { type: 'PERCENTAGE', label: 'Percentage off', hint: 'e.g. 10% off the order', group: 'Discount' },
  { type: 'FIXED_AMOUNT', label: 'Amount off', hint: 'e.g. LKR 200 off the order', group: 'Discount' },
  { type: 'PRODUCT', label: 'Product discount', hint: 'Off chosen items', group: 'Discount' },
  { type: 'CATEGORY', label: 'Category discount', hint: 'e.g. 10% off all drinks', group: 'Discount' },
  { type: 'QUANTITY', label: 'Quantity discount', hint: 'Buy 3 or more, save', group: 'Discount' },
  { type: 'MIN_ORDER', label: 'Minimum spend', hint: 'Spend LKR 5,000, get LKR 500 off', group: 'Discount' },
  { type: 'BOGO', label: 'Buy one get one free', hint: 'Buy a burger, get another free', group: 'Free items & combos' },
  { type: 'BUY_X_GET_Y_FREE', label: 'Buy X get Y free', hint: 'Buy 2, get 1 free', group: 'Free items & combos' },
  { type: 'BUY_X_GET_Y_DISCOUNT', label: 'Buy X get Y cheaper', hint: 'Buy 2, the 3rd half price', group: 'Free items & combos' },
  { type: 'FREE_PRODUCT', label: 'Free product', hint: 'Buy 2 rice, soup added free', group: 'Free items & combos' },
  { type: 'COMBO', label: 'Combo price', hint: 'Kottu + drink + fries for LKR 1,650', group: 'Free items & combos' },
  { type: 'TIME', label: 'Time of day', hint: 'Happy hour 3–6 pm', group: 'Who and when' },
  { type: 'DAY_OF_WEEK', label: 'Day of the week', hint: 'Weekend specials', group: 'Who and when' },
  { type: 'CUSTOMER', label: 'Chosen customers', hint: 'An offer for named customers', group: 'Who and when' },
  { type: 'SEGMENT', label: 'Customer group', hint: 'e.g. VIP customers', group: 'Who and when' },
  { type: 'FIRST_PURCHASE', label: 'First purchase', hint: 'Welcome offer for new customers', group: 'Who and when' },
  { type: 'LOYALTY_MEMBER', label: 'Loyalty members', hint: 'Only for loyalty members', group: 'Who and when' },
  { type: 'COUPON', label: 'Coupon code', hint: 'Applies when the code is given', group: 'Who and when' },
];
export const TYPE_LABEL = Object.fromEntries(TYPE_PRESETS.map((p) => [p.type, p.label])) as Record<PromotionType, string>;

const orderPercent: DiscountReward = { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: 1000, amountMinor: null, minQuantity: null };
const itemsPercent: DiscountReward = { kind: 'DISCOUNT', scope: 'ITEMS', targets: [], percentBp: 1000, amountMinor: null, minQuantity: null };

export function emptyPromotion(type: PromotionType = 'PERCENTAGE'): PromotionInput {
  return applyPreset(
    {
      name: '',
      description: null,
      type,
      priority: 0,
      stacking: 'COMBINE',
      branchIds: [],
      startsOn: null,
      endsOn: null,
      startTime: null,
      endTime: null,
      days: [],
      minOrderMinor: null,
      customerIds: [],
      segments: [],
      firstPurchaseOnly: false,
      loyaltyMembersOnly: false,
      couponCode: null,
      maxRedemptions: null,
      maxPerCustomer: null,
      budgetMinor: null,
      reward: orderPercent,
    },
    type,
  );
}

/** Switches the type and fills in the matching starting rule. Who/when fields already set are kept. */
export function applyPreset(p: PromotionInput, type: PromotionType): PromotionInput {
  const next: PromotionInput = { ...p, type };
  const buyGet = (buyQuantity: number, getQuantity: number, percentBp: number | null, priceMinor: number | null, addAutomatically = false): PromotionReward => ({
    kind: 'BUY_GET',
    buy: p.reward.kind === 'BUY_GET' ? p.reward.buy : [],
    buyQuantity,
    get: [],
    getQuantity,
    percentBp,
    priceMinor,
    addAutomatically,
    maxPerOrder: null,
  });
  switch (type) {
    case 'PERCENTAGE':
      return { ...next, reward: orderPercent };
    case 'FIXED_AMOUNT':
      return { ...next, reward: { ...orderPercent, percentBp: null, amountMinor: 20000 } };
    case 'PRODUCT':
    case 'CATEGORY':
      return { ...next, reward: itemsPercent };
    case 'QUANTITY':
      return { ...next, reward: { ...itemsPercent, minQuantity: 3 } };
    case 'MIN_ORDER':
      return { ...next, minOrderMinor: p.minOrderMinor ?? 500000, reward: { ...orderPercent, percentBp: null, amountMinor: 50000 } };
    case 'BOGO':
      return { ...next, reward: buyGet(1, 1, 10_000, null) };
    case 'BUY_X_GET_Y_FREE':
      return { ...next, reward: buyGet(2, 1, 10_000, null) };
    case 'BUY_X_GET_Y_DISCOUNT':
      return { ...next, reward: buyGet(2, 1, 5000, null) };
    case 'FREE_PRODUCT':
      return { ...next, reward: buyGet(2, 1, 10_000, null, true) };
    case 'COMBO':
      return {
        ...next,
        reward: {
          kind: 'COMBO',
          components: [
            { targets: [], quantity: 1 },
            { targets: [], quantity: 1 },
          ],
          priceMinor: 0,
          maxPerOrder: null,
        },
      };
    case 'TIME':
      return { ...next, startTime: p.startTime ?? '15:00', endTime: p.endTime ?? '18:00', reward: p.reward.kind === 'DISCOUNT' ? p.reward : itemsPercent };
    case 'DAY_OF_WEEK':
      return { ...next, days: p.days.length ? p.days : [0, 6], reward: p.reward.kind === 'DISCOUNT' ? p.reward : itemsPercent };
    case 'FIRST_PURCHASE':
      return { ...next, firstPurchaseOnly: true, reward: p.reward.kind === 'DISCOUNT' ? p.reward : orderPercent };
    case 'LOYALTY_MEMBER':
      return { ...next, loyaltyMembersOnly: true, reward: p.reward.kind === 'DISCOUNT' ? p.reward : orderPercent };
    default:
      return next;
  }
}

/** The input part of a saved promotion, for editing. */
export function inputOf(p: Promotion): PromotionInput {
  const { name, description, type, priority, stacking, branchIds, startsOn, endsOn, startTime, endTime, days, minOrderMinor, customerIds, segments, firstPurchaseOnly, loyaltyMembersOnly, loyaltyTiers, couponCode, uniqueCoupons, maxRedemptions, maxPerCustomer, budgetMinor, reward } = p;
  return { name, description, type, priority, stacking, branchIds, startsOn, endsOn, startTime, endTime, days, minOrderMinor, customerIds, segments, firstPurchaseOnly, loyaltyMembersOnly, loyaltyTiers: loyaltyTiers ?? [], couponCode, uniqueCoupons: uniqueCoupons ?? false, maxRedemptions, maxPerCustomer, budgetMinor, reward };
}

const pct = (bp: number) => `${(bp / 100).toLocaleString('en-LK', { maximumFractionDigits: 2 })}%`;

export function targetText(targets: PromotionTarget[], names: Partial<Names>): string {
  if (targets.length === 0) return 'any item';
  return targets
    .map((t) => {
      if (t.categoryId) return `any ${names.categories?.[t.categoryId] ?? 'category'}`;
      const name = names.products?.[t.productId ?? ''] ?? 'an item';
      return t.variantId ? `${name} (${names.variants?.[t.variantId] ?? 'one size'})` : name;
    })
    .join(' or ');
}

/** The rule in one plain sentence, e.g. "Buy 2 Chicken Fried Rice, get 1 Vegetable Soup free". */
export function rewardText(r: PromotionReward, names: Partial<Names>, currency = 'LKR'): string {
  if (r.kind === 'DISCOUNT') {
    const off = r.percentBp ? `${pct(r.percentBp)} off` : `${money(r.amountMinor ?? 0, currency)} off`;
    if (r.scope === 'ORDER') return `${off} the whole order`;
    return `${off} ${r.amountMinor ? 'each ' : ''}${targetText(r.targets, names)}${r.minQuantity ? ` when buying ${r.minQuantity} or more` : ''}`;
  }
  if (r.kind === 'BUY_GET') {
    const what = r.percentBp === 10_000 ? 'free' : r.percentBp ? `at ${pct(r.percentBp)} off` : `for ${money(r.priceMinor ?? 0, currency)} each`;
    const get = r.get.length ? targetText(r.get, names) : r.getQuantity === 1 ? 'another' : 'more';
    return `Buy ${r.buyQuantity} ${targetText(r.buy, names)}, get ${r.getQuantity} ${get} ${what}${r.addAutomatically ? ' (added by the till)' : ''}${r.maxPerOrder ? `, up to ${r.maxPerOrder} times per order` : ''}`;
  }
  return `${r.components.map((c) => `${c.quantity > 1 ? `${c.quantity} × ` : ''}${targetText(c.targets, names)}`).join(' + ')} for ${money(r.priceMinor, currency)}`;
}

/** When and for whom, e.g. ["Sat, Sun", "15:00–18:00", "VIP customers"]. */
export function conditionTexts(p: PromotionInput, names: Partial<Names>, currency = 'LKR'): string[] {
  const out: string[] = [];
  if (p.startsOn || p.endsOn) out.push(p.startsOn && p.endsOn ? `${p.startsOn} to ${p.endsOn}` : p.startsOn ? `From ${p.startsOn}` : `Until ${p.endsOn}`);
  if (p.days.length) out.push(p.days.map((d) => DAY_NAMES[d]).join(', '));
  if (p.startTime || p.endTime) out.push(`${p.startTime ?? '00:00'}–${p.endTime ?? '24:00'}`);
  if (p.minOrderMinor) out.push(`Spend at least ${money(p.minOrderMinor, currency)}`);
  if (p.branchIds.length) out.push(`Only at ${p.branchIds.map((b) => names.branches?.[b] ?? 'a branch').join(', ')}`);
  if (p.customerIds.length) out.push(`Only for ${p.customerIds.map((c) => names.customers?.[c] ?? 'a customer').join(', ')}`);
  if (p.segments.length) out.push(`Only for ${p.segments.join(', ')} customers`);
  if (p.firstPurchaseOnly) out.push('First purchase only');
  if (p.loyaltyMembersOnly) out.push('Loyalty members only');
  if (p.loyaltyTiers?.length) out.push(`Only for ${p.loyaltyTiers.join(', ')} tier`);
  if (p.couponCode) out.push(`Coupon ${p.couponCode}`);
  if (p.uniqueCoupons) out.push('Needs one of its own coupon codes');
  if (p.maxRedemptions) out.push(`Up to ${p.maxRedemptions} uses`);
  if (p.maxPerCustomer) out.push(`${p.maxPerCustomer} per customer`);
  if (p.budgetMinor) out.push(`Budget ${money(p.budgetMinor, currency)}`);
  return out;
}

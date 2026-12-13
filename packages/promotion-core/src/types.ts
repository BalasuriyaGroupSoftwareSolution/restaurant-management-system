/**
 * Promotion rules as the cloud stores them and the tills cache them.
 * All money is integer minor units (cents). Percentages are basis points
 * (1000 = 10%). Dates and times are in the branch's own time zone.
 */

/** The 18 kinds a manager picks from. They are presets of the rule below, kept for reports. */
export const PromotionType = {
  Percentage: 'PERCENTAGE',
  FixedAmount: 'FIXED_AMOUNT',
  BuyOneGetOne: 'BOGO',
  BuyXGetYFree: 'BUY_X_GET_Y_FREE',
  BuyXGetYDiscount: 'BUY_X_GET_Y_DISCOUNT',
  FreeProduct: 'FREE_PRODUCT',
  Combo: 'COMBO',
  Quantity: 'QUANTITY',
  Category: 'CATEGORY',
  Product: 'PRODUCT',
  MinimumOrder: 'MIN_ORDER',
  TimeBased: 'TIME',
  DayOfWeek: 'DAY_OF_WEEK',
  Customer: 'CUSTOMER',
  Segment: 'SEGMENT',
  FirstPurchase: 'FIRST_PURCHASE',
  LoyaltyMember: 'LOYALTY_MEMBER',
  Coupon: 'COUPON',
} as const;
export type PromotionType = (typeof PromotionType)[keyof typeof PromotionType];
export const PROMOTION_TYPES = Object.values(PromotionType);

/**
 * How a promotion gets on with others on the same order:
 * - COMBINE: may apply together with other promotions.
 * - EXCLUSIVE: applies alone; never together with another.
 * - BEST_ONLY: if it is in play, only the single most valuable promotion applies.
 * - ONE_PER_PRODUCT: may combine, but never on a product another promotion already touched.
 * Whatever the policy, one unit of an item gets at most one item promotion,
 * and a free item is never given twice.
 */
export const StackingPolicy = {
  Combine: 'COMBINE',
  Exclusive: 'EXCLUSIVE',
  BestOnly: 'BEST_ONLY',
  OnePerProduct: 'ONE_PER_PRODUCT',
} as const;
export type StackingPolicy = (typeof StackingPolicy)[keyof typeof StackingPolicy];

/** A product (optionally one size or type of it) or a whole menu category. */
export interface PromotionTarget {
  productId?: string | null;
  /** Only this size/type of the product. Null: any. */
  variantId?: string | null;
  categoryId?: string | null;
}

/** Percent or amount off items or the whole order. Covers percentage, fixed, product, category, quantity and spend promotions. */
export interface DiscountReward {
  kind: 'DISCOUNT';
  /** ORDER: off the order total. ITEMS: off each matching item. */
  scope: 'ORDER' | 'ITEMS';
  /** For ITEMS: the items it applies to. */
  targets: PromotionTarget[];
  /** Exactly one of percentBp / amountMinor. For ITEMS, amountMinor is off each unit. */
  percentBp?: number | null;
  amountMinor?: number | null;
  /** For ITEMS: needs at least this many matching units on the order (quantity discounts). */
  minQuantity?: number | null;
}

/** Buy X (of these) and get Y (of those) free or cheaper. Covers BOGO, buy X get Y, free product. */
export interface BuyGetReward {
  kind: 'BUY_GET';
  buy: PromotionTarget[];
  buyQuantity: number;
  /** Empty: the same items as `buy` (e.g. buy one burger, get another burger). */
  get: PromotionTarget[];
  getQuantity: number;
  /** Exactly one: percent off the Y items (10000 = free), or a price for each Y item. */
  percentBp?: number | null;
  priceMinor?: number | null;
  /** Put the free item on the order automatically when it is not there. Needs one product in `get`. */
  addAutomatically?: boolean;
  /** Most times it can apply on one order. Null: as often as the order allows. */
  maxPerOrder?: number | null;
}

/** A set of items sold together at one price. Extras (modifiers) are still charged. */
export interface ComboReward {
  kind: 'COMBO';
  components: { targets: PromotionTarget[]; quantity: number }[];
  priceMinor: number;
  maxPerOrder?: number | null;
}

export type PromotionReward = DiscountReward | BuyGetReward | ComboReward;

export interface PromotionDefinition {
  id: string;
  /** Goes up on every change. The order keeps the version it used. */
  version: number;
  name: string;
  type: PromotionType;
  /** Higher goes first. */
  priority: number;
  stacking: StackingPolicy;
  /** Null or empty: every branch. */
  branchIds?: string[] | null;
  /** YYYY-MM-DD, both days included. */
  startsOn?: string | null;
  endsOn?: string | null;
  /** HH:MM. The end is not included. An end before the start runs past midnight. */
  startTime?: string | null;
  endTime?: string | null;
  /** 0 = Sunday ... 6 = Saturday. Null or empty: every day. */
  days?: number[] | null;
  /** The order's menu-price total (before promotions) must be at least this. */
  minOrderMinor?: number | null;
  /** Only these customers. */
  customerIds?: string[] | null;
  /** Only customers in one of these groups (e.g. VIP). */
  segments?: string[] | null;
  firstPurchaseOnly?: boolean;
  loyaltyMembersOnly?: boolean;
  /** Only customers in one of these loyalty tiers (tier benefits, loyalty v2). Upper-case tier codes. */
  loyaltyTiers?: string[] | null;
  /** Needs this coupon code on the order (one code shared by everyone). */
  couponCode?: string | null;
  /**
   * Needs one of the promotion's own issued codes (PromotionContext.coupons):
   * each code has its own expiry, use limit and, optionally, customer.
   */
  uniqueCoupons?: boolean;
  maxRedemptions?: number | null;
  maxPerCustomer?: number | null;
  /** Total discount this promotion may give, across all orders. */
  budgetMinor?: number | null;
  reward: PromotionReward;
}

/** One order line as the engine sees it. Voided lines are left out by the caller. */
export interface PromotionLine {
  id: string;
  productId: string;
  variantId?: string | null;
  categoryId?: string | null;
  quantity: number;
  /** One unit, including size and extras. Item promotions discount this. */
  unitPriceMinor: number;
  /** One unit without extras. Combos price this, so extras are still charged. */
  baseUnitPriceMinor?: number;
  /** Set on a free item the till added for this promotion. */
  rewardOf?: string | null;
}

export interface PromotionCustomer {
  id: string;
  segments: string[];
  /** Paid orders before this one (from the last sync plus this till's own). */
  previousOrders: number;
  loyaltyMember: boolean;
  /** The customer's loyalty tier code, when they have one. */
  loyaltyTier?: string | null;
}

export interface PromotionUsage {
  /** Orders that used the promotion, as far as this place knows. */
  total: number;
  /** Of those, by the customer on this order. */
  byCustomer: number;
  /** Discount already given. */
  discountMinor: number;
}

/** One issued coupon code (unique codes). */
export interface IssuedCoupon {
  promotionId: string;
  /** Only this customer may use it. Null: anyone with the code. */
  customerId: string | null;
  /** Last day it can be used (YYYY-MM-DD). Null: until the promotion ends. */
  expiresOn: string | null;
  maxUses: number;
  /** Uses so far, as far as this place knows. */
  uses: number;
}

export interface PromotionContext {
  /** The branch's local date (YYYY-MM-DD), time (HH:MM) and weekday (0 = Sunday). */
  date: string;
  time: string;
  weekday: number;
  branchId: string;
  customer?: PromotionCustomer | null;
  /** Coupon codes entered on the order. */
  couponCodes?: string[];
  /** Issued unique coupon codes, by code (capital letters). */
  coupons?: Record<string, IssuedCoupon>;
  usage?: Record<string, PromotionUsage>;
  /** Promotions a manager took off this order. */
  excludedPromotionIds?: string[];
  /** Customer promotions (for a customer or group) go before others. Default true. */
  customerFirst?: boolean;
}

export interface AppliedLine {
  lineId: string;
  /** Units of the line this promotion discounted. */
  units: number;
  discountMinor: number;
}

export interface AppliedPromotion {
  promotionId: string;
  version: number;
  name: string;
  type: PromotionType;
  /** Total saving from this promotion. */
  discountMinor: number;
  lines: AppliedLine[];
  /** Its part of the order discount (ORDER scope). */
  orderDiscountMinor: number;
  /** Units given free (100% off). */
  freeUnits: number;
  /** Times it applied (a combo twice, buy 2 get 1 three times...). */
  times: number;
  couponCode: string | null;
}

/** Why an eligible-looking promotion did not apply, for the cashier and for checks. */
export type SkipReason =
  | 'NOT_THIS_BRANCH'
  | 'NOT_STARTED'
  | 'ENDED'
  | 'NOT_THIS_DAY'
  | 'NOT_THIS_TIME'
  | 'CUSTOMER_NEEDED'
  | 'NOT_THIS_CUSTOMER'
  | 'NOT_FIRST_PURCHASE'
  | 'NOT_LOYALTY_MEMBER'
  | 'NOT_THIS_TIER'
  | 'COUPON_NEEDED'
  | 'COUPON_EXPIRED'
  | 'COUPON_USED'
  | 'LIMIT_REACHED'
  | 'CUSTOMER_LIMIT_REACHED'
  | 'BUDGET_USED'
  | 'BELOW_MINIMUM'
  | 'ITEMS_MISSING'
  | 'NOT_COMBINABLE'
  | 'REMOVED_BY_MANAGER';

export interface RewardLineChange {
  promotionId: string;
  productId: string;
  variantId: string | null;
  /** How many free units the till should have on the order for this promotion (0: remove). */
  quantity: number;
}

export interface PromotionResult {
  /** Discount per line id, to pass to the tax engine as lineDiscountMinor. */
  lineDiscounts: Record<string, number>;
  /** Order discount from promotions, to add to any manual order discount. */
  orderDiscountMinor: number;
  totalDiscountMinor: number;
  applied: AppliedPromotion[];
  skipped: { promotionId: string; reason: SkipReason }[];
  /**
   * Free items the till adds itself. When an entry's quantity differs from
   * the till's own reward lines for that promotion, the till changes them
   * and runs the engine again (the second run then agrees).
   */
  rewardLines: RewardLineChange[];
}

/**
 * Where a promotion is in its life. Only ACTIVE ones reach the tills.
 * DRAFT -> PENDING_APPROVAL -> ACTIVE <-> PAUSED -> ENDED. Any edit sends it back to DRAFT.
 */
export const PromotionStatus = {
  Draft: 'DRAFT',
  PendingApproval: 'PENDING_APPROVAL',
  Active: 'ACTIVE',
  Paused: 'PAUSED',
  Ended: 'ENDED',
} as const;
export type PromotionStatus = (typeof PromotionStatus)[keyof typeof PromotionStatus];

/** Whether the cloud's own promotion calculation agrees with the till's, like the tax check. */
export const PromoCheck = {
  /** The order had no automatic promotions and the cloud found none either. */
  None: 'NONE',
  Ok: 'OK',
  /** The till gave a different promotion discount. The sale stands; a manager should look at it. */
  Mismatch: 'MISMATCH',
  /** The till used a promotion version the cloud does not have, so it could not be checked. */
  NotChecked: 'NOT_CHECKED',
} as const;
export type PromoCheck = (typeof PromoCheck)[keyof typeof PromoCheck];

/** What a till downloads: the promotions it may apply, and how much each has been used (GET /sync/promotions). */
export interface PromotionFeed {
  promotions: PromotionDefinition[];
  /** Counted by the cloud from synced orders. The till adds its own orders not yet sent. */
  usage: Record<string, { total: number; discountMinor: number }>;
  /** Issued unique coupon codes of these promotions, by code (uses as the cloud counts them). */
  coupons?: Record<string, IssuedCoupon>;
  /** The loyalty programme, when it is switched on (same shape as shared-types LoyaltyRules). */
  loyalty?: { enabled: boolean; spendPerPointMinor: number; pointValueMinor: number; minRedeemPoints: number; maxRedeemBp: number;
    /** Rewards bought with points (loyalty v2, Advanced loyalty only). */
    rewards?: { id: string; name: string; kind: 'FREE_ITEM' | 'AMOUNT_OFF'; pointsCost: number; productId: string | null; amountMinor: number | null; branchIds: string[]; tierKeys: string[] }[];
  } | null;
  serverTime: string;
}

/** An order line as the till saves it, enough to build the engine's lines on the till and in the cloud alike. */
export interface OrderLineForPromotions {
  id: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  unitPriceMinor: number;
  modifiers: { priceMinor: number }[];
  voidedAt: string | null;
  rewardOf?: string | null;
}

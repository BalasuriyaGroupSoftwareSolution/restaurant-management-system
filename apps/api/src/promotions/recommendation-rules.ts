import type { PromotionReward } from '@dineflow/promotion-core';

/**
 * Offer suggestions for one customer, made by plain rules with a written
 * reason. Pure functions: the same figures on the same day always give the
 * same suggestions. Nothing here reaches a till: a manager approves a
 * suggestion first, which creates a promotion for that customer only.
 *
 * No "chance they will use it" is shown: there is no redemption history to
 * measure that yet. The estimated cost is the discount the customer would
 * get on their usual order, not a forecast of profit.
 */

export const RecommendationKind = {
  /** A discount on the item they buy most. */
  FavouriteItem: 'FAVOURITE_ITEM',
  /** A regular who stopped coming: an offer to come back. */
  WinBack: 'WIN_BACK',
  /** Birthday in the next two weeks. */
  Birthday: 'BIRTHDAY',
} as const;
export type RecommendationKind = (typeof RecommendationKind)[keyof typeof RecommendationKind];

/** The least data before any suggestion is made. */
export const MIN_ORDERS = 3;
export const MIN_ORDERS_BIRTHDAY = 2;

export interface CustomerFacts {
  customerId: string;
  name: string;
  /** YYYY-MM-DD or null. */
  dateOfBirth: string | null;
  orders: number;
  averageOrderMinor: number;
  lastPurchaseAt: Date | null;
  averageDaysBetweenVisits: number | null;
  /** Ranked; quantity and orders are all-time paid. */
  favouriteProducts: { id: string; name: string; quantity: number; orders: number }[];
}

/** The promotion a suggestion would create (fields of PromotionInputDto). */
export interface ProposedPromotion {
  name: string;
  description: string;
  type: string;
  priority: number;
  stacking: string;
  branchIds: string[];
  startsOn: string;
  endsOn: string;
  startTime: null;
  endTime: null;
  days: number[];
  minOrderMinor: null;
  customerIds: string[];
  segments: string[];
  firstPurchaseOnly: false;
  loyaltyMembersOnly: false;
  couponCode: null;
  maxRedemptions: null;
  maxPerCustomer: number;
  budgetMinor: null;
  reward: PromotionReward;
}

export interface Suggestion {
  kind: RecommendationKind;
  /** For FAVOURITE_ITEM: the product; keeps one open suggestion per kind and customer. */
  reason: string;
  proposal: ProposedPromotion;
  basis: Record<string, unknown>;
  estimatedCostMinor: number;
}

const DAY = 86_400_000;

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** Days from `today` (YYYY-MM-DD) to the next birthday; 29 Feb counts as 28 Feb in other years. */
export function daysToBirthday(dateOfBirth: string, today: string): number {
  const [, m, d] = dateOfBirth.split('-').map(Number) as [number, number, number];
  const year = Number(today.slice(0, 4));
  const on = (y: number) => {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const day = m === 2 && d === 29 && !leap ? 28 : d;
    return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };
  let next = on(year);
  if (next < today) next = on(year + 1);
  return Math.round((Date.parse(`${next}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
}

function base(c: CustomerFacts, name: string, description: string, startsOn: string, endsOn: string, maxPerCustomer: number, reward: PromotionReward, type: string): ProposedPromotion {
  return {
    name,
    description,
    type,
    priority: 0,
    stacking: 'COMBINE',
    branchIds: [],
    startsOn,
    endsOn,
    startTime: null,
    endTime: null,
    days: [],
    minOrderMinor: null,
    customerIds: [c.customerId],
    segments: [],
    firstPurchaseOnly: false,
    loyaltyMembersOnly: false,
    couponCode: null,
    maxRedemptions: null,
    maxPerCustomer,
    budgetMinor: null,
    reward,
  };
}

const percentOf = (minor: number, bp: number) => Math.round((minor * bp) / 10_000);
const first = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * Suggestions for one customer today. `priceOf` gives the menu price of a
 * product now (null when it is no longer sold).
 */
export function suggestFor(c: CustomerFacts, today: string, now: Date, priceOf: (productId: string) => number | null): Suggestion[] {
  const out: Suggestion[] = [];
  const daysSince = c.lastPurchaseAt ? Math.floor((now.getTime() - c.lastPurchaseAt.getTime()) / DAY) : null;

  // Favourite item: bought in 3+ orders, and still coming (bought in the last 60 days).
  const fav = c.favouriteProducts[0];
  const favPrice = fav ? priceOf(fav.id) : null;
  if (c.orders >= MIN_ORDERS && fav && fav.orders >= MIN_ORDERS && favPrice !== null && daysSince !== null && daysSince <= 60) {
    const bp = 1000;
    const perOrder = fav.quantity / fav.orders;
    const visits = Math.max(1, Math.min(3, c.averageDaysBetweenVisits ? Math.round(30 / c.averageDaysBetweenVisits) : 1));
    const perVisit = percentOf(Math.round(favPrice * perOrder), bp);
    out.push({
      kind: RecommendationKind.FavouriteItem,
      reason: `Bought ${fav.name} in ${fav.orders} of ${c.orders} orders`,
      proposal: base(c, `${first(c.name)}: 10% off ${fav.name}`, `Suggested offer: ${fav.name} is this customer's favourite.`, today, addDays(today, 29), 3, { kind: 'DISCOUNT', scope: 'ITEMS', targets: [{ productId: fav.id }], percentBp: bp }, 'PRODUCT'),
      basis: { productId: fav.id, productName: fav.name, ordersWithItem: fav.orders, orders: c.orders, usualQuantity: Math.round(perOrder * 10) / 10, priceMinor: favPrice, expectedVisits30Days: visits, costPerVisitMinor: perVisit },
      estimatedCostMinor: perVisit * visits,
    });
  }

  // Win back: came 3+ times, nothing for 45 to 120 days.
  if (c.orders >= MIN_ORDERS && daysSince !== null && daysSince >= 45 && daysSince <= 120) {
    const bp = 1500;
    out.push({
      kind: RecommendationKind.WinBack,
      reason: `Came ${c.orders} times, but not for ${daysSince} days`,
      proposal: base(c, `${first(c.name)}: welcome back, 15% off`, 'Suggested offer to bring back a regular customer.', today, addDays(today, 20), 1, { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: bp }, 'CUSTOMER'),
      basis: { orders: c.orders, daysSinceLastVisit: daysSince, averageOrderMinor: c.averageOrderMinor },
      estimatedCostMinor: percentOf(c.averageOrderMinor, bp),
    });
  }

  // Birthday within 14 days, for customers who have bought at least twice.
  if (c.dateOfBirth && c.orders >= MIN_ORDERS_BIRTHDAY) {
    const days = daysToBirthday(c.dateOfBirth, today);
    if (days <= 14) {
      const bp = 2000;
      const birthday = addDays(today, days);
      out.push({
        kind: RecommendationKind.Birthday,
        reason: days === 0 ? 'Birthday today' : `Birthday in ${days} day${days === 1 ? '' : 's'} (${birthday.slice(5)})`,
        proposal: base(c, `${first(c.name)}: birthday 20% off`, 'Suggested birthday offer, for the birthday week.', today, addDays(birthday, 7), 1, { kind: 'DISCOUNT', scope: 'ORDER', targets: [], percentBp: bp }, 'CUSTOMER'),
        basis: { birthday, orders: c.orders, averageOrderMinor: c.averageOrderMinor },
        estimatedCostMinor: percentOf(c.averageOrderMinor, bp),
      });
    }
  }
  return out;
}

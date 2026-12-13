import { PROMOTION_TYPES, StackingPolicy, type PromotionDefinition, type PromotionTarget } from './types.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const isMoney = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 1;

function targetsProblem(targets: PromotionTarget[] | undefined, what: string, required: boolean): string | null {
  if (!Array.isArray(targets)) return `${what}: choose products or categories`;
  if (required && targets.length === 0) return `${what}: choose at least one product or category`;
  if (targets.length > 200) return `${what}: too many products or categories`;
  for (const t of targets) {
    if (!t || (!t.productId && !t.categoryId)) return `${what}: each choice needs a product or a category`;
    if (t.productId && t.categoryId) return `${what}: choose a product or a category, not both`;
    if (t.variantId && !t.productId) return `${what}: a size or type needs its product`;
  }
  return null;
}

/** One reward amount: a percent (0-100%) or an amount, not both. */
function oneAmount(percentBp: number | null | undefined, amount: number | null | undefined, what: string, allowZeroPrice = false): string | null {
  const hasPercent = percentBp !== null && percentBp !== undefined;
  const hasAmount = amount !== null && amount !== undefined;
  if (hasPercent === hasAmount) return `${what}: give a percentage or an amount`;
  if (hasPercent && (!Number.isInteger(percentBp) || percentBp! <= 0 || percentBp! > 10_000)) return `${what}: the percentage must be more than 0 and at most 100`;
  if (hasAmount && (!isMoney(amount) || (!allowZeroPrice && amount === 0))) return `${what}: the amount must be more than 0`;
  return null;
}

/**
 * Problems with a promotion, in plain words; empty when it can be saved.
 * The cloud checks this on every save, and the back office form shows the
 * same messages before sending.
 */
export function promotionProblems(p: PromotionDefinition): string[] {
  const out: string[] = [];
  const add = (problem: string | null) => problem && out.push(problem);
  if (!p.name?.trim()) add('Give the promotion a name');
  if (!PROMOTION_TYPES.includes(p.type)) add('Choose a promotion type');
  if (!Object.values(StackingPolicy).includes(p.stacking)) add('Choose how it combines with other promotions');
  if (!Number.isInteger(p.priority) || p.priority < 0 || p.priority > 1000) add('Priority must be a whole number from 0 to 1000');
  if (p.startsOn && !DATE.test(p.startsOn)) add('Start date is not a date');
  if (p.endsOn && !DATE.test(p.endsOn)) add('End date is not a date');
  if (p.startsOn && p.endsOn && p.endsOn < p.startsOn) add('The end date is before the start date');
  if (p.startTime && !TIME.test(p.startTime)) add('Start time must be HH:MM');
  if (p.endTime && !TIME.test(p.endTime)) add('End time must be HH:MM');
  if (p.startTime && p.endTime && p.startTime === p.endTime) add('Start and end time are the same');
  if (p.days && (p.days.length > 7 || p.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6))) add('Days must be Sunday to Saturday');
  if (p.minOrderMinor !== null && p.minOrderMinor !== undefined && !isMoney(p.minOrderMinor)) add('Minimum order must be an amount');
  for (const [value, what] of [
    [p.maxRedemptions, 'Maximum uses'],
    [p.maxPerCustomer, 'Maximum uses per customer'],
  ] as const) {
    if (value !== null && value !== undefined && !isCount(value)) add(`${what} must be a whole number of at least 1`);
  }
  if (p.budgetMinor !== null && p.budgetMinor !== undefined && (!isMoney(p.budgetMinor) || p.budgetMinor === 0)) add('Budget must be more than 0');
  if (p.couponCode !== null && p.couponCode !== undefined && !/^[A-Z0-9-]{3,32}$/.test(p.couponCode)) add('Coupon code: 3 to 32 capital letters, digits or -');
  if (p.couponCode && p.uniqueCoupons) add('Choose one shared coupon code or unique codes, not both');
  if (p.maxPerCustomer && !needsCustomer(p)) add('A limit per customer needs a customer rule (customers, groups, first purchase or loyalty members)');

  const r = p.reward;
  if (!r) add('Choose what the customer gets');
  else if (r.kind === 'DISCOUNT') {
    if (r.scope !== 'ORDER' && r.scope !== 'ITEMS') add('Choose whether the discount is off items or the whole order');
    if (r.scope === 'ITEMS') add(targetsProblem(r.targets, 'Discounted items', true));
    add(oneAmount(r.percentBp, r.amountMinor, 'Discount'));
    if (r.minQuantity !== null && r.minQuantity !== undefined && !isCount(r.minQuantity)) add('Minimum quantity must be at least 1');
  } else if (r.kind === 'BUY_GET') {
    add(targetsProblem(r.buy, 'Items to buy', true));
    add(targetsProblem(r.get, 'Items they get', false));
    if (!isCount(r.buyQuantity) || r.buyQuantity > 100) add('Buy quantity must be 1 to 100');
    if (!isCount(r.getQuantity) || r.getQuantity > 100) add('Get quantity must be 1 to 100');
    add(oneAmount(r.percentBp, r.priceMinor, 'Reward', true));
    if (r.addAutomatically && !(r.get.length === 1 && r.get[0]!.productId) && !(r.get.length === 0 && r.buy.length === 1 && r.buy[0]!.productId)) {
      add('To add the free item automatically, choose exactly one product to give');
    }
    if (r.maxPerOrder !== null && r.maxPerOrder !== undefined && !isCount(r.maxPerOrder)) add('Times per order must be at least 1');
  } else if (r.kind === 'COMBO') {
    if (!Array.isArray(r.components) || r.components.length < 2) add('A combo needs at least two items');
    else
      r.components.forEach((c, i) => {
        add(targetsProblem(c.targets, `Combo item ${i + 1}`, true));
        if (!isCount(c.quantity) || c.quantity > 50) add(`Combo item ${i + 1}: quantity must be 1 to 50`);
      });
    if (!isMoney(r.priceMinor) || r.priceMinor === 0) add('Combo price must be more than 0');
    if (r.maxPerOrder !== null && r.maxPerOrder !== undefined && !isCount(r.maxPerOrder)) add('Times per order must be at least 1');
  } else add('Choose what the customer gets');
  return out;
}

/** Does the promotion depend on who the customer is? */
export function needsCustomer(p: PromotionDefinition): boolean {
  return !!(p.customerIds?.length || p.segments?.length || p.firstPurchaseOnly || p.loyaltyMembersOnly || p.loyaltyTiers?.length);
}

import { needsCustomer } from './validate.js';
import { scheduleProblem } from './window.js';
import {
  StackingPolicy,
  type AppliedLine,
  type AppliedPromotion,
  type BuyGetReward,
  type ComboReward,
  type DiscountReward,
  type PromotionContext,
  type PromotionDefinition,
  type PromotionLine,
  type PromotionResult,
  type PromotionTarget,
  type RewardLineChange,
  type SkipReason,
} from './types.js';

/**
 * The promotion engine. The till runs it on every change to an order, and
 * the cloud runs it again on every synced order to check the till.
 *
 * Same input, same output: promotions are tried in a fixed order (customer
 * promotions first, then higher priority, then id), lines keep their order,
 * there is no clock or randomness inside, and all money is whole minor units.
 *
 * It only works out discounts. The tax engine then takes them as line
 * discounts and an order discount, and charges VAT on what is left, so tax
 * stays correct whatever promotions do.
 *
 * Rules that always hold:
 * - One unit of an item takes part in at most one item promotion, as a unit
 *   bought to qualify or as a unit discounted. So nothing is discounted twice
 *   and a free item is never given twice.
 * - Order discounts are worked out last, on what is left after item
 *   promotions, and never take the order below zero.
 * - A free item the till added for a promotion counts only for that promotion.
 */

/** Menu prices of products the engine may add as free items, by `productId:variantId` (variantId empty for none). */
export type RewardPrices = Record<string, number>;

export const rewardPriceKey = (productId: string, variantId?: string | null) => `${productId}:${variantId ?? ''}`;

interface State {
  /** Units of each line already used by an item promotion. */
  taken: number[];
  lineDiscount: number[];
  /** Products touched by applied promotions, and those locked by a one-per-product promotion. */
  touched: Set<string>;
  locked: Set<string>;
}

interface Outcome {
  lines: AppliedLine[];
  /** Value of the free items still to be added (counts when picking the best promotion). */
  pendingValue: number;
  times: number;
  freeUnits: number;
  /** Free item lines wanted for this promotion (addAutomatically only). */
  reward: RewardLineChange | null;
  /** The state after applying it. */
  state: State;
}

const halfUp = (num: number, den: number) => Math.floor((num * 2 + den) / (den * 2));
const percentOf = (amount: number, bp: number) => halfUp(amount * bp, 10_000);

function matches(t: PromotionTarget, line: PromotionLine): boolean {
  if (t.productId) return line.productId === t.productId && (!t.variantId || line.variantId === t.variantId);
  return !!t.categoryId && line.categoryId === t.categoryId;
}

const isCustomerPromotion = (p: PromotionDefinition) => needsCustomer(p);

function sortPromotions(promotions: PromotionDefinition[], customerFirst: boolean): PromotionDefinition[] {
  return [...promotions].sort((a, b) => {
    if (customerFirst) {
      const ca = isCustomerPromotion(a) ? 0 : 1;
      const cb = isCustomerPromotion(b) ? 0 : 1;
      if (ca !== cb) return ca - cb;
    }
    if (a.priority !== b.priority) return b.priority - a.priority;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

const cloneState = (s: State): State => ({
  taken: [...s.taken],
  lineDiscount: [...s.lineDiscount],
  touched: new Set(s.touched),
  locked: new Set(s.locked),
});

/** Lines this promotion may use, with how many units are still free to use. */
function pool(p: PromotionDefinition, lines: PromotionLine[], s: State, targets: PromotionTarget[], allowOwnRewards: boolean): number[] {
  const out: number[] = [];
  lines.forEach((line, i) => {
    if (line.rewardOf && !(allowOwnRewards && line.rewardOf === p.id)) return;
    if (s.locked.has(line.productId)) return;
    if (p.stacking === StackingPolicy.OnePerProduct && s.touched.has(line.productId)) return;
    if (line.quantity - s.taken[i]! <= 0) return;
    if (targets.some((t) => matches(t, line))) out.push(i);
  });
  return out;
}

/** Takes up to n units from the given lines, cheapest or dearest first (ties: earlier line first), marking them taken. */
function pick(lines: PromotionLine[], lineIdx: number[], n: number, price: (i: number) => number, order: 'cheapest' | 'dearest', taken: number[]): { i: number; units: number }[] {
  const sorted = [...lineIdx].sort((a, b) => (price(a) !== price(b) ? (order === 'cheapest' ? price(a) - price(b) : price(b) - price(a)) : a - b));
  const picked: { i: number; units: number }[] = [];
  let left = n;
  for (const i of sorted) {
    if (left === 0) break;
    const units = Math.min(left, lines[i]!.quantity - taken[i]!);
    if (units <= 0) continue;
    taken[i]! += units;
    picked.push({ i, units });
    left -= units;
  }
  return picked;
}

function undo(picked: { i: number; units: number }[], taken: number[]) {
  for (const { i, units } of picked) taken[i]! -= units;
}

/** Splits `total` over weights so the parts add up exactly (largest remainder; ties: earlier first). */
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const parts = weights.map((w) => Math.floor((w * total) / sum));
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => ({ i, rem: (w * total) % sum })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    parts[i]! += 1;
    left -= 1;
  }
  return parts;
}

function addLineDiscount(acc: Map<number, AppliedLine>, lines: PromotionLine[], i: number, units: number, discount: number) {
  const prev = acc.get(i) ?? {
    lineId: lines[i]!.id,
    units: 0,
    discountMinor: 0,
  };
  acc.set(i, {
    lineId: prev.lineId,
    units: prev.units + units,
    discountMinor: prev.discountMinor + discount,
  });
}

function finish(p: PromotionDefinition, lines: PromotionLine[], s: State, acc: Map<number, AppliedLine>, touchedLines: number[]): State {
  for (const [i, l] of acc) s.lineDiscount[i]! += l.discountMinor;
  for (const i of touchedLines) {
    s.touched.add(lines[i]!.productId);
    if (p.stacking === StackingPolicy.OnePerProduct) s.locked.add(lines[i]!.productId);
  }
  return s;
}

function applyItemDiscount(p: PromotionDefinition, r: DiscountReward, lines: PromotionLine[], start: State): Outcome | SkipReason {
  const s = cloneState(start);
  const eligible = pool(p, lines, s, r.targets, false);
  const units = eligible.reduce((n, i) => n + lines[i]!.quantity - s.taken[i]!, 0);
  if (units === 0 || (r.minQuantity && units < r.minQuantity)) return 'ITEMS_MISSING';
  const acc = new Map<number, AppliedLine>();
  for (const i of eligible) {
    const line = lines[i]!;
    const n = line.quantity - s.taken[i]!;
    const discount = r.percentBp ? percentOf(n * line.unitPriceMinor, r.percentBp) : n * Math.min(r.amountMinor ?? 0, line.unitPriceMinor);
    s.taken[i]! += n;
    if (discount > 0) addLineDiscount(acc, lines, i, n, discount);
  }
  if (acc.size === 0) return 'ITEMS_MISSING';
  return {
    lines: [...acc.values()],
    pendingValue: 0,
    times: 1,
    freeUnits: r.percentBp === 10_000 ? units : 0,
    reward: null,
    state: finish(p, lines, s, acc, eligible),
  };
}

function applyBuyGet(p: PromotionDefinition, r: BuyGetReward, lines: PromotionLine[], start: State, prices: RewardPrices): Outcome | SkipReason {
  const s = cloneState(start);
  const getTargets = r.get.length > 0 ? r.get : r.buy;
  const auto = r.addAutomatically ? (getTargets[0] ?? null) : null;
  const autoPrice = auto?.productId ? prices[rewardPriceKey(auto.productId, auto.variantId)] : undefined;
  const buyLines = pool(p, lines, s, r.buy, false);
  const getLines = pool(p, lines, s, getTargets, true);
  const unit = (i: number) => lines[i]!.unitPriceMinor;
  const discountOn = (value: number) => (r.percentBp ? percentOf(value, r.percentBp) : Math.max(0, value - (r.priceMinor ?? value)));

  const acc = new Map<number, AppliedLine>();
  const touched: number[] = [];
  let times = 0;
  let virtual = 0;
  let autoUsed = 0;
  let freeUnits = 0;
  while (r.maxPerOrder == null || times < r.maxPerOrder) {
    const bought = pick(lines, buyLines, r.buyQuantity, unit, 'dearest', s.taken);
    if (bought.reduce((n, b) => n + b.units, 0) < r.buyQuantity) {
      undo(bought, s.taken);
      break;
    }
    const got = pick(lines, getLines, r.getQuantity, unit, 'cheapest', s.taken);
    const short = r.getQuantity - got.reduce((n, g) => n + g.units, 0);
    if (short > 0 && (autoPrice === undefined || auto === null)) {
      undo(got, s.taken);
      undo(bought, s.taken);
      break;
    }
    virtual += short;
    times++;
    for (const b of bought) touched.push(b.i);
    for (const g of got) {
      touched.push(g.i);
      const d = g.units * discountOn(unit(g.i));
      if (d > 0) addLineDiscount(acc, lines, g.i, g.units, d);
      if (lines[g.i]!.rewardOf === p.id) autoUsed += g.units;
      if (d === g.units * unit(g.i)) freeUnits += g.units;
    }
  }
  if (times === 0) return 'ITEMS_MISSING';
  const pendingValue = virtual * discountOn(autoPrice ?? 0);
  if (acc.size === 0 && pendingValue === 0) return 'ITEMS_MISSING';
  const reward = auto?.productId
    ? {
        promotionId: p.id,
        productId: auto.productId,
        variantId: auto.variantId ?? null,
        quantity: autoUsed + virtual,
      }
    : null;
  return {
    lines: [...acc.values()],
    pendingValue,
    times,
    freeUnits,
    reward,
    state: finish(p, lines, s, acc, touched),
  };
}

function applyCombo(p: PromotionDefinition, r: ComboReward, lines: PromotionLine[], start: State): Outcome | SkipReason {
  const s = cloneState(start);
  const base = (i: number) => lines[i]!.baseUnitPriceMinor ?? lines[i]!.unitPriceMinor;
  const pools = r.components.map((c) => pool(p, lines, s, c.targets, false));
  const acc = new Map<number, AppliedLine>();
  const touched: number[] = [];
  let times = 0;
  while (r.maxPerOrder == null || times < r.maxPerOrder) {
    const picked: { i: number; units: number }[] = [];
    let complete = true;
    r.components.forEach((c, k) => {
      if (!complete) return;
      const got = pick(lines, pools[k]!, c.quantity, base, 'cheapest', s.taken);
      picked.push(...got);
      if (got.reduce((n, g) => n + g.units, 0) < c.quantity) complete = false;
    });
    const normal = picked.reduce((sum, g) => sum + g.units * base(g.i), 0);
    if (!complete || normal <= r.priceMinor) {
      undo(picked, s.taken);
      break;
    }
    times++;
    const shares = allocate(
      normal - r.priceMinor,
      picked.map((g) => g.units * base(g.i)),
    );
    picked.forEach((g, k) => {
      touched.push(g.i);
      addLineDiscount(acc, lines, g.i, g.units, shares[k]!);
    });
  }
  if (times === 0) return 'ITEMS_MISSING';
  return {
    lines: [...acc.values()].filter((l) => l.discountMinor > 0),
    pendingValue: 0,
    times,
    freeUnits: 0,
    reward: null,
    state: finish(p, lines, s, acc, touched),
  };
}

function applyItems(p: PromotionDefinition, lines: PromotionLine[], s: State, prices: RewardPrices): Outcome | SkipReason {
  const r = p.reward;
  if (r.kind === 'DISCOUNT') return applyItemDiscount(p, r, lines, s);
  if (r.kind === 'BUY_GET') return applyBuyGet(p, r, lines, s, prices);
  return applyCombo(p, r, lines, s);
}

const isOrderLevel = (p: PromotionDefinition) => p.reward.kind === 'DISCOUNT' && p.reward.scope === 'ORDER';

function orderDiscount(p: PromotionDefinition, base: number): number {
  const r = p.reward as DiscountReward;
  return Math.min(base, r.percentBp ? percentOf(base, r.percentBp) : (r.amountMinor ?? 0));
}

function eligibility(p: PromotionDefinition, ctx: PromotionContext, menuTotal: number): SkipReason | null {
  if (ctx.excludedPromotionIds?.includes(p.id)) return 'REMOVED_BY_MANAGER';
  const schedule = scheduleProblem(p, ctx);
  if (schedule) return schedule;
  if (p.couponCode && !(ctx.couponCodes ?? []).some((c) => c.trim().toUpperCase() === p.couponCode)) return 'COUPON_NEEDED';
  const customer = ctx.customer ?? null;
  if (p.uniqueCoupons) {
    const coupon = uniqueCoupon(p, ctx);
    if (typeof coupon === 'string') return coupon;
  }
  if (needsCustomer(p) || p.maxPerCustomer) {
    if (!customer) return 'CUSTOMER_NEEDED';
    if (p.customerIds?.length && !p.customerIds.includes(customer.id)) return 'NOT_THIS_CUSTOMER';
    if (p.segments?.length && !p.segments.some((s) => customer.segments.includes(s))) return 'NOT_THIS_CUSTOMER';
    if (p.firstPurchaseOnly && customer.previousOrders > 0) return 'NOT_FIRST_PURCHASE';
    if (p.loyaltyMembersOnly && !customer.loyaltyMember) return 'NOT_LOYALTY_MEMBER';
    if (p.loyaltyTiers?.length && !(customer.loyaltyTier && p.loyaltyTiers.includes(customer.loyaltyTier.toUpperCase()))) return 'NOT_THIS_TIER';
  }
  const usage = ctx.usage?.[p.id];
  if (p.maxRedemptions && (usage?.total ?? 0) >= p.maxRedemptions) return 'LIMIT_REACHED';
  if (p.maxPerCustomer && (usage?.byCustomer ?? 0) >= p.maxPerCustomer) return 'CUSTOMER_LIMIT_REACHED';
  if (p.budgetMinor && (usage?.discountMinor ?? 0) >= p.budgetMinor) return 'BUDGET_USED';
  if (p.minOrderMinor && menuTotal < p.minOrderMinor) return 'BELOW_MINIMUM';
  return null;
}

/**
 * The issued code on the order for this promotion, or why none can be used.
 * With several codes for the same promotion, the first usable one (by code) is used.
 */
function uniqueCoupon(p: PromotionDefinition, ctx: PromotionContext): { code: string } | SkipReason {
  const entered = [...new Set((ctx.couponCodes ?? []).map((c) => c.trim().toUpperCase()))].sort();
  const mine = entered.filter((c) => ctx.coupons?.[c]?.promotionId === p.id);
  if (mine.length === 0) return 'COUPON_NEEDED';
  let reason: SkipReason = 'COUPON_NEEDED';
  for (const code of mine) {
    const c = ctx.coupons![code]!;
    if (c.expiresOn && ctx.date > c.expiresOn) {
      reason = 'COUPON_EXPIRED';
      continue;
    }
    if (c.customerId && ctx.customer?.id !== c.customerId) {
      reason = ctx.customer ? 'NOT_THIS_CUSTOMER' : 'CUSTOMER_NEEDED';
      continue;
    }
    if (c.uses >= c.maxUses) {
      reason = 'COUPON_USED';
      continue;
    }
    return { code };
  }
  return reason;
}

const budgetLeft = (p: PromotionDefinition, ctx: PromotionContext) => (p.budgetMinor ? p.budgetMinor - (ctx.usage?.[p.id]?.discountMinor ?? 0) : Infinity);

/**
 * Works out every automatic promotion for an order.
 *
 * `promotions` are the ACTIVE promotions the caller has (the till's cache or
 * the cloud's table). `rewardPrices` are menu prices for items the engine
 * may add free; without a price it cannot add that item.
 */
export function evaluatePromotions(promotions: PromotionDefinition[], lines: PromotionLine[], ctx: PromotionContext, rewardPrices: RewardPrices = {}): PromotionResult {
  for (const l of lines) {
    if (!Number.isSafeInteger(l.quantity) || l.quantity <= 0) throw new Error(`Line ${l.id}: quantity must be a positive whole number`);
    if (!Number.isSafeInteger(l.unitPriceMinor) || l.unitPriceMinor < 0) throw new Error(`Line ${l.id}: price must be whole minor units`);
  }
  const empty = (): State => ({
    taken: lines.map(() => 0),
    lineDiscount: lines.map(() => 0),
    touched: new Set(),
    locked: new Set(),
  });
  const menuTotal = lines.filter((l) => !l.rewardOf).reduce((sum, l) => sum + l.quantity * l.unitPriceMinor, 0);
  const skipped: PromotionResult['skipped'] = [];
  const candidates: PromotionDefinition[] = [];
  for (const p of sortPromotions(promotions, ctx.customerFirst ?? true)) {
    const problem = eligibility(p, ctx, menuTotal);
    if (problem) skipped.push({ promotionId: p.id, reason: problem });
    else candidates.push(p);
  }

  /** What a promotion is worth on the order alone (for "best only"). */
  const standalone = (p: PromotionDefinition): number => {
    if (isOrderLevel(p)) return Math.min(orderDiscount(p, menuTotal), budgetLeft(p, ctx));
    const o = applyItems(p, lines, empty(), rewardPrices);
    if (typeof o === 'string') return 0;
    const value = o.lines.reduce((sum, l) => sum + l.discountMinor, 0) + o.pendingValue;
    return value > budgetLeft(p, ctx) ? 0 : value;
  };

  let state = empty();
  const chosen: { p: PromotionDefinition; outcome: Outcome | null }[] = [];
  const tryApply = (p: PromotionDefinition): boolean => {
    if (isOrderLevel(p)) {
      chosen.push({ p, outcome: null });
      return true;
    }
    const o = applyItems(p, lines, state, rewardPrices);
    if (typeof o === 'string') {
      skipped.push({ promotionId: p.id, reason: o });
      return false;
    }
    if (o.lines.reduce((sum, l) => sum + l.discountMinor, 0) > budgetLeft(p, ctx)) {
      skipped.push({ promotionId: p.id, reason: 'BUDGET_USED' });
      return false;
    }
    state = o.state;
    chosen.push({ p, outcome: o });
    return true;
  };

  for (let k = 0; k < candidates.length; k++) {
    const p = candidates[k]!;
    const alone = p.stacking === StackingPolicy.Exclusive || p.stacking === StackingPolicy.BestOnly;
    if (alone && chosen.length > 0) {
      skipped.push({ promotionId: p.id, reason: 'NOT_COMBINABLE' });
      continue;
    }
    if (p.stacking === StackingPolicy.BestOnly) {
      // Only the single most valuable promotion of all those still in play (ties: the earlier one).
      const rest = candidates.slice(k);
      let best = p;
      let bestValue = standalone(p);
      for (const q of rest.slice(1)) {
        const v = standalone(q);
        if (v > bestValue) {
          best = q;
          bestValue = v;
        }
      }
      if (bestValue > 0 && tryApply(best)) {
        for (const q of rest) if (q !== best) skipped.push({ promotionId: q.id, reason: 'NOT_COMBINABLE' });
        break;
      }
      continue;
    }
    if (!tryApply(p)) continue;
    if (p.stacking === StackingPolicy.Exclusive) {
      for (const q of candidates.slice(k + 1)) skipped.push({ promotionId: q.id, reason: 'NOT_COMBINABLE' });
      break;
    }
  }

  // Order discounts last, on what is left after item promotions.
  let base = lines.reduce((sum, l, i) => sum + l.quantity * l.unitPriceMinor - state.lineDiscount[i]!, 0);
  const applied: AppliedPromotion[] = [];
  const rewardWanted = new Map<string, RewardLineChange>();
  let orderTotal = 0;
  for (const { p, outcome } of chosen) {
    const unique = p.uniqueCoupons ? uniqueCoupon(p, ctx) : null;
    const couponCode = p.couponCode ?? (unique && typeof unique !== 'string' ? unique.code : null);
    const head = {
      promotionId: p.id,
      version: p.version,
      name: p.name,
      type: p.type,
      couponCode,
    };
    if (!outcome) {
      const amount = Math.min(orderDiscount(p, base), budgetLeft(p, ctx));
      if (amount <= 0) {
        skipped.push({ promotionId: p.id, reason: 'ITEMS_MISSING' });
        continue;
      }
      base -= amount;
      orderTotal += amount;
      applied.push({
        ...head,
        discountMinor: amount,
        lines: [],
        orderDiscountMinor: amount,
        freeUnits: 0,
        times: 1,
      });
      continue;
    }
    if (outcome.reward) rewardWanted.set(p.id, outcome.reward);
    const discount = outcome.lines.reduce((sum, l) => sum + l.discountMinor, 0);
    applied.push({
      ...head,
      discountMinor: discount,
      lines: outcome.lines,
      orderDiscountMinor: 0,
      freeUnits: outcome.freeUnits,
      times: outcome.times,
    });
  }

  // Free items the till added: keep them in step with what each promotion now gives.
  const have = new Map<string, { productId: string; variantId: string | null; quantity: number }>();
  for (const l of lines) {
    if (!l.rewardOf) continue;
    const prev = have.get(l.rewardOf);
    have.set(l.rewardOf, {
      productId: l.productId,
      variantId: l.variantId ?? null,
      quantity: (prev?.quantity ?? 0) + l.quantity,
    });
  }
  const rewardLines: RewardLineChange[] = [];
  for (const [id, want] of rewardWanted) if ((have.get(id)?.quantity ?? 0) !== want.quantity) rewardLines.push(want);
  for (const [id, h] of have)
    if (!rewardWanted.has(id))
      rewardLines.push({
        promotionId: id,
        productId: h.productId,
        variantId: h.variantId,
        quantity: 0,
      });
  rewardLines.sort((a, b) => (a.promotionId < b.promotionId ? -1 : a.promotionId > b.promotionId ? 1 : 0));

  const lineDiscounts: Record<string, number> = {};
  lines.forEach((l, i) => {
    if (state.lineDiscount[i]! > 0) lineDiscounts[l.id] = state.lineDiscount[i]!;
  });
  const itemTotal = Object.values(lineDiscounts).reduce((a, b) => a + b, 0);
  return {
    lineDiscounts,
    orderDiscountMinor: orderTotal,
    totalDiscountMinor: itemTotal + orderTotal,
    applied,
    skipped,
    rewardLines,
  };
}

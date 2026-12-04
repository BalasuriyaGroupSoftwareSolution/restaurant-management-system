import { PriceMode, type TaxCategory } from './categories.js';
import { assertMinorUnits } from './money.js';
import { rateOn, type CountryTaxPack } from './pack.js';

/**
 * The tax engine. The POS (receipt totals, offline) and the cloud (reports,
 * tax invoices) both call calculateOrder, so the same order always gives the
 * same numbers in both places. All amounts are integers in minor units (cents).
 */

export interface OrderLineInput {
  id: string;
  /** Whole units (plates, cups, grams for G...). */
  quantity: number;
  /** Price of one unit including chosen size and modifiers, in the line's price mode. */
  unitPriceMinor: number;
  priceMode: PriceMode;
  taxCategory: TaxCategory;
  /** Discount on this line, in minor units, in the line's price mode. */
  lineDiscountMinor?: number;
}

export type OrderDiscount = { type: 'PERCENT'; basisPoints: number } | { type: 'AMOUNT'; amountMinor: number } | null;

export interface OrderInput {
  lines: OrderLineInput[];
  /** Spread over the lines in proportion to their amounts after line discounts. */
  orderDiscount?: OrderDiscount;
  /** Date of supply, YYYY-MM-DD in the country's time zone. Chooses the rate. */
  date: string;
}

export interface LineResult {
  id: string;
  /** quantity x unit price, before discounts, in the line's price mode. */
  grossBeforeDiscountMinor: number;
  lineDiscountMinor: number;
  /** This line's share of the order discount. */
  orderDiscountMinor: number;
  /** Amount without tax. */
  netMinor: number;
  taxMinor: number;
  /** What the customer pays for the line. */
  totalMinor: number;
  rateBasisPoints: number | null;
  taxCategory: TaxCategory;
}

export interface TaxBreakdown {
  taxCategory: TaxCategory;
  rateBasisPoints: number | null;
  netMinor: number;
  taxMinor: number;
}

export interface OrderResult {
  lines: LineResult[];
  breakdown: TaxBreakdown[];
  discountMinor: number;
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
  packVersion: string;
}

const B = (n: number) => BigInt(n);

/** Rounds num/den (both positive BigInt) half up to an integer. */
function divHalfUp(num: bigint, den: bigint): bigint {
  return (num * 2n + den) / (den * 2n);
}

/**
 * Splits `total` into integer parts proportional to `weights` (largest
 * remainder), so the parts always add up exactly to the total.
 */
export function allocate(total: number, weights: readonly (number | bigint)[]): number[] {
  assertMinorUnits(total, 'allocation total');
  if (weights.length === 0) return [];
  const W = weights.map((w) => BigInt(w));
  if (W.some((w) => w < 0n)) throw new Error('Allocation weights cannot be negative');
  const S = W.reduce((a, b) => a + b, 0n);
  if (S === 0n) return weights.map((_, i) => (i === 0 ? total : 0));
  const T = B(total);
  const raw = W.map((w) => w * T);
  const parts = raw.map((r) => r / S);
  let left = T - parts.reduce((a, b) => a + b, 0n);
  const order = raw
    .map((r, i) => ({ i, rem: r % S }))
    .sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.i - b.i));
  for (const { i } of order) {
    if (left <= 0n) break;
    parts[i]! += 1n;
    left -= 1n;
  }
  return parts.map(Number);
}

export function calculateOrder(pack: CountryTaxPack, input: OrderInput): OrderResult {
  // 1. Line amounts after line discounts.
  const prepared = input.lines.map((line) => {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) throw new Error(`Line ${line.id}: quantity must be a positive whole number`);
    assertMinorUnits(line.unitPriceMinor, `line ${line.id} price`);
    if (line.unitPriceMinor < 0) throw new Error(`Line ${line.id}: price cannot be negative`);
    const gross = line.quantity * line.unitPriceMinor;
    assertMinorUnits(gross, `line ${line.id} amount`);
    const lineDiscount = line.lineDiscountMinor ?? 0;
    assertMinorUnits(lineDiscount, `line ${line.id} discount`);
    if (lineDiscount < 0 || lineDiscount > gross) throw new Error(`Line ${line.id}: discount must be between 0 and the line amount`);
    const untaxed = pack.untaxedCategories.includes(line.taxCategory);
    const rate = untaxed ? null : rateOn(pack, line.taxCategory, input.date).rateBasisPoints;
    return { line, gross, lineDiscount, afterLine: gross - lineDiscount, rate };
  });

  // 2. Order discount, spread over lines by their amounts.
  const base = prepared.reduce((a, p) => a + p.afterLine, 0);
  let orderDiscount = 0;
  const d = input.orderDiscount ?? null;
  if (d?.type === 'PERCENT') {
    if (!Number.isInteger(d.basisPoints) || d.basisPoints < 0 || d.basisPoints > 10_000) throw new Error('Discount percent must be 0-100%');
    orderDiscount = Number(divHalfUp(B(base) * B(d.basisPoints), 10_000n));
  } else if (d?.type === 'AMOUNT') {
    assertMinorUnits(d.amountMinor, 'order discount');
    if (d.amountMinor < 0 || d.amountMinor > base) throw new Error('Order discount must be between 0 and the order amount');
    orderDiscount = d.amountMinor;
  }
  const shares = allocate(orderDiscount, prepared.map((p) => p.afterLine));
  const amounts = prepared.map((p, i) => ({ ...p, orderShare: shares[i]!, amount: p.afterLine - shares[i]! }));

  // 3. Tax per (category, rate) group, worked out exactly on the group's total and rounded once.
  const groups = new Map<string, typeof amounts>();
  for (const a of amounts) {
    const key = `${a.line.taxCategory}|${a.rate ?? 'none'}`;
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  const taxByLine = new Map<string, number>();
  const breakdown: TaxBreakdown[] = [];
  for (const members of groups.values()) {
    const rate = members[0]!.rate;
    const category = members[0]!.line.taxCategory;
    let groupTax = 0;
    if (rate !== null && rate > 0) {
      const r = B(rate);
      const incl = members.filter((m) => m.line.priceMode === PriceMode.INCLUSIVE).reduce((s, m) => s + B(m.amount), 0n);
      const excl = members.filter((m) => m.line.priceMode === PriceMode.EXCLUSIVE).reduce((s, m) => s + B(m.amount), 0n);
      // incl * r / (10000 + r)  +  excl * r / 10000, over a common denominator.
      const num = incl * r * 10_000n + excl * r * (10_000n + r);
      const den = 10_000n * (10_000n + r);
      groupTax = Number(divHalfUp(num, den));
    }
    // Each line's share of the rounded group tax, by its exact (unrounded) tax.
    // Exact tax of each line, scaled to whole numbers: incl = amount*r/(10000+r), excl = amount*r/10000.
    const weights = members.map((m) => {
      if (rate === null || rate === 0) return 0n;
      return m.line.priceMode === PriceMode.INCLUSIVE
        ? divHalfUp(B(m.amount) * B(rate) * 1_000_000n, B(10_000 + rate))
        : B(m.amount) * B(rate) * 100n;
    });
    const lineTaxes = allocate(groupTax, weights);
    members.forEach((m, i) => taxByLine.set(m.line.id, lineTaxes[i]!));
    const net = members.reduce((s, m, i) => s + (m.line.priceMode === PriceMode.INCLUSIVE ? m.amount - lineTaxes[i]! : m.amount), 0);
    breakdown.push({ taxCategory: category, rateBasisPoints: rate, netMinor: net, taxMinor: groupTax });
  }

  const lines: LineResult[] = amounts.map((a) => {
    const tax = taxByLine.get(a.line.id) ?? 0;
    const inclusive = a.line.priceMode === PriceMode.INCLUSIVE;
    return {
      id: a.line.id,
      grossBeforeDiscountMinor: a.gross,
      lineDiscountMinor: a.lineDiscount,
      orderDiscountMinor: a.orderShare,
      netMinor: inclusive ? a.amount - tax : a.amount,
      taxMinor: tax,
      totalMinor: inclusive ? a.amount : a.amount + tax,
      rateBasisPoints: a.rate,
      taxCategory: a.line.taxCategory,
    };
  });

  const sum = (f: (l: LineResult) => number) => lines.reduce((s, l) => s + f(l), 0);
  return {
    lines,
    breakdown: breakdown.sort((a, b) => a.taxCategory.localeCompare(b.taxCategory) || (a.rateBasisPoints ?? -1) - (b.rateBasisPoints ?? -1)),
    discountMinor: sum((l) => l.lineDiscountMinor + l.orderDiscountMinor),
    netMinor: sum((l) => l.netMinor),
    taxMinor: sum((l) => l.taxMinor),
    totalMinor: sum((l) => l.totalMinor),
    packVersion: pack.version,
  };
}

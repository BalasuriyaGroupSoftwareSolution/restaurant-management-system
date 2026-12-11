import type { OrderLineForPromotions, PromotionLine } from './types.js';

/**
 * The engine's lines for a saved order: voided lines left out, the price of
 * one unit without extras kept for combos. The till and the cloud's check use
 * this same function, so both see the order the same way.
 */
export function promotionLinesOf(lines: OrderLineForPromotions[], categoryOf: (productId: string) => string | null | undefined): PromotionLine[] {
  return lines
    .filter((l) => !l.voidedAt)
    .map((l) => ({
      id: l.id,
      productId: l.productId,
      variantId: l.variantId,
      categoryId: categoryOf(l.productId) ?? null,
      quantity: l.quantity,
      unitPriceMinor: l.unitPriceMinor,
      baseUnitPriceMinor: Math.max(0, l.unitPriceMinor - (l.modifiers ?? []).reduce((s, m) => s + m.priceMinor, 0)),
      rewardOf: l.rewardOf ?? null,
    }));
}

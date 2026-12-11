import type { Product, Variant } from './menu.types';

/**
 * Types and portions (e.g. Fried Rice: Chicken / Egg / Mix x Normal / Full).
 *
 * How it is stored: the product keeps the two row titles (option1Name "Type",
 * option2Name "Portion"), and each combination that is sold is one variant
 * with its own full price and its two values (option1 "Chicken", option2
 * "Full"). The till shows the rows as big buttons and sells the matching variant.
 */

/** "Chicken, Egg , Mix" -> ['Chicken', 'Egg', 'Mix'] (blanks and repeats dropped). */
export const splitValues = (text: string) => [...new Set(text.split(',').map((v) => v.trim()).filter(Boolean))];

/** The grid cell key for a combination. Row 2 may be absent (''). */
export const cellKey = (a: string, b: string) => `${a.toLowerCase()}|${b.toLowerCase()}`;

/** What the drawer starts with for a product: its rows, values and prices (as minor units). */
export function readOptions(p: Product) {
  if (p.option1Name) {
    const values1 = [...new Set(p.variants.map((v) => v.option1 ?? '').filter(Boolean))];
    const values2 = p.option2Name ? [...new Set(p.variants.map((v) => v.option2 ?? '').filter(Boolean))] : [];
    const prices = new Map(p.variants.map((v) => [cellKey(v.option1 ?? '', p.option2Name ? (v.option2 ?? '') : ''), v.priceMinor]));
    return { name1: p.option1Name, name2: p.option2Name ?? '', values1, values2, prices };
  }
  // Plain sizes from before options existed become the values of one "Size" row.
  if (p.variants.length > 0) {
    return { name1: 'Size', name2: '', values1: p.variants.map((v) => v.name), values2: [], prices: new Map(p.variants.map((v) => [cellKey(v.name, ''), v.priceMinor])) };
  }
  return { name1: 'Type', name2: 'Portion', values1: [], values2: [], prices: new Map<string, number>() };
}

/**
 * The variants to send to the API for the grid. A cell left empty means that
 * combination is not sold. Existing variants keep their ids (matched by their
 * values, or by name for plain sizes), so branch prices and price history stay.
 */
export function buildVariants(
  p: Product,
  values1: string[],
  values2: string[],
  prices: Map<string, number>,
): { id?: string; name: string; priceMinor: number; option1: string; option2: string | null; sortOrder: number }[] {
  const out: { id?: string; name: string; priceMinor: number; option1: string; option2: string | null; sortOrder: number }[] = [];
  const cols = values2.length > 0 ? values2 : [''];
  for (const a of values1) {
    for (const b of cols) {
      const price = prices.get(cellKey(a, b));
      if (price === undefined) continue;
      const existing: Variant | undefined =
        p.variants.find((v) => (v.option1 ?? '').toLowerCase() === a.toLowerCase() && (v.option2 ?? '').toLowerCase() === b.toLowerCase()) ??
        p.variants.find((v) => !v.option1 && v.name.toLowerCase() === (b ? `${a} · ${b}` : a).toLowerCase());
      out.push({
        ...(existing ? { id: existing.id } : {}),
        name: b ? `${a} · ${b}` : a,
        priceMinor: price,
        option1: a,
        option2: b || null,
        sortOrder: out.length,
      });
    }
  }
  return out;
}

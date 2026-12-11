import type { BranchMenuProduct } from '@dineflow/shared-types';

/**
 * The till's quick entry box. The cashier types part of a name (or an item
 * code, or scans a barcode) and presses Enter to add the best match.
 * A leading "3*" (or "3x", "3 x") sets the quantity: "3*fri" = 3 x Fried Rice.
 */
export function parseQuickEntry(raw: string): { quantity: number; text: string } {
  const m = /^\s*(\d{1,3})\s*[*xX]\s*(.*)$/.exec(raw);
  if (m) return { quantity: Math.max(1, Number(m[1])), text: m[2]!.trim() };
  return { quantity: 1, text: raw.trim() };
}

/**
 * Products matching the typed text, best first:
 * 1. an exact item code (SKU) or barcode,
 * 2. names that start with the text ("fri" -> Fried Rice),
 * 3. names with a word that starts with it ("rice" -> Fried Rice),
 * 4. names that contain it anywhere.
 */
export function matchProducts(products: BranchMenuProduct[], text: string): BranchMenuProduct[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const exact = products.filter((p) => p.sku?.toLowerCase() === q || p.barcode?.toLowerCase() === q);
  if (exact.length > 0) return exact;
  const name = (p: BranchMenuProduct) => p.name.toLowerCase();
  const starts = products.filter((p) => name(p).startsWith(q));
  const word = products.filter((p) => !starts.includes(p) && name(p).split(/\s+/).some((w) => w.startsWith(q)));
  const inside = products.filter((p) => !starts.includes(p) && !word.includes(p) && name(p).includes(q));
  return [...starts, ...word, ...inside];
}

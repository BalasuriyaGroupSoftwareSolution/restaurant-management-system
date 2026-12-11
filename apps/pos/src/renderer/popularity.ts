import type { BranchMenuProduct } from '@dineflow/shared-types';

/**
 * What sells most on this till, for the Popular tab. Kept in the screen's own
 * storage (no cloud call, works offline). Counts fade by a fifth each day, so
 * today's favourites rise and last month's specials drop out.
 */
const KEY = 'dineflow.till.popular';
const FADE_PER_DAY = 0.8;

type Store = { day: string; counts: Record<string, number> };

const today = (now: Date) => now.toISOString().slice(0, 10);

function load(storage: Pick<Storage, 'getItem'>, now: Date): Store {
  let stored: Store | null;
  try {
    stored = JSON.parse(storage.getItem(KEY) ?? 'null') as Store | null;
  } catch {
    stored = null;
  }
  if (!stored?.counts) return { day: today(now), counts: {} };
  const days = Math.max(0, Math.round((Date.parse(today(now)) - Date.parse(stored.day)) / 86_400_000));
  if (days === 0) return stored;
  const counts: Record<string, number> = {};
  const fade = FADE_PER_DAY ** days;
  for (const [id, n] of Object.entries(stored.counts)) if (n * fade >= 0.5) counts[id] = n * fade;
  return { day: today(now), counts };
}

/** Call when an item is added to an order. */
export function recordSale(productId: string, quantity: number, storage: Storage = localStorage, now = new Date()): void {
  const store = load(storage, now);
  store.counts[productId] = (store.counts[productId] ?? 0) + Math.max(1, quantity);
  storage.setItem(KEY, JSON.stringify(store));
}

/** The best sellers still on the menu, most sold first. Empty until something is sold. */
export function popularProducts(products: BranchMenuProduct[], limit = 12, storage: Pick<Storage, 'getItem'> = localStorage, now = new Date()): BranchMenuProduct[] {
  const { counts } = load(storage, now);
  return products
    .filter((p) => (counts[p.id] ?? 0) > 0)
    .sort((a, b) => counts[b.id]! - counts[a.id]! || a.name.localeCompare(b.name))
    .slice(0, limit);
}

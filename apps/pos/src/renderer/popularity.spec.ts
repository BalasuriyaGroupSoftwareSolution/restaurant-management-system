import { describe, expect, it } from 'vitest';
import type { BranchMenuProduct } from '@dineflow/shared-types';
import { popularProducts, recordSale } from './popularity';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
}
const product = (id: string, name: string) => ({ id, name }) as BranchMenuProduct;
const menu = [product('a', 'Kottu'), product('b', 'Tea'), product('c', 'Rice'), product('d', 'Cake')];

describe('Popular items on this till', () => {
  it('is empty until something sells, then lists best sellers first', () => {
    const storage = memoryStorage();
    const day = new Date('2026-12-11T08:00:00Z');
    expect(popularProducts(menu, 12, storage, day)).toEqual([]);
    recordSale('b', 1, storage, day);
    recordSale('a', 3, storage, day);
    recordSale('b', 1, storage, day);
    expect(popularProducts(menu, 12, storage, day).map((p) => p.name)).toEqual(['Kottu', 'Tea']);
    expect(popularProducts(menu, 1, storage, day).map((p) => p.name)).toEqual(['Kottu']);
  });

  it('lets old favourites fade and ignores items no longer on the menu', () => {
    const storage = memoryStorage();
    recordSale('a', 2, storage, new Date('2026-11-01T08:00:00Z'));
    recordSale('zz', 9, storage, new Date('2026-12-11T08:00:00Z'));
    recordSale('c', 1, storage, new Date('2026-12-11T08:00:00Z'));
    expect(popularProducts(menu, 12, storage, new Date('2026-12-11T09:00:00Z')).map((p) => p.name)).toEqual(['Rice']);
  });
});

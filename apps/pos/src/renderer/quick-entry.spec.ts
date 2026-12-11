import { describe, expect, it } from 'vitest';
import type { BranchMenuProduct } from '@dineflow/shared-types';
import { matchProducts, parseQuickEntry } from './quick-entry';

const product = (id: string, name: string, sku: string | null = null): BranchMenuProduct => ({
  id, name, sku, categoryId: 'c', description: null, barcode: null, taxCategory: 'STANDARD', priceMode: 'INCLUSIVE',
  unitCode: 'PLATE', priceMinor: 100, kitchenStation: null, imagePath: null, variants: [], options: [], modifierGroupIds: [],
});

describe('Quick entry box', () => {
  it('reads an optional quantity in front of the text', () => {
    expect(parseQuickEntry('fri')).toEqual({ quantity: 1, text: 'fri' });
    expect(parseQuickEntry('3*fri')).toEqual({ quantity: 3, text: 'fri' });
    expect(parseQuickEntry(' 2 x Kottu ')).toEqual({ quantity: 2, text: 'Kottu' });
    expect(parseQuickEntry('7up')).toEqual({ quantity: 1, text: '7up' });
  });

  it('puts item codes first, then names that start with the text', () => {
    const menu = [product('a', 'Egg Fried Rice'), product('b', 'Fried Rice'), product('c', 'Rice and Curry', 'FR1'), product('d', 'Plain Tea')];
    expect(matchProducts(menu, 'fri').map((p) => p.id)).toEqual(['b', 'a']);
    expect(matchProducts(menu, 'rice').map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(matchProducts(menu, 'fr1').map((p) => p.id)).toEqual(['c']);
    expect(matchProducts(menu, '')).toEqual([]);
  });
});

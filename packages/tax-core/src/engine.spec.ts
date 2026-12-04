import { describe, expect, it } from 'vitest';
import { allocate, calculateOrder } from './engine.js';
import type { CountryTaxPack } from './pack.js';

const PACK: CountryTaxPack = {
  receiptNotice: { lines: ['Not a tax invoice'], source: 'test' },
  countryCode: 'XX',
  currencyCode: 'XXX',
  currencyDecimals: 2,
  timeZone: 'UTC',
  version: 'test',
  taxName: 'VAT',
  categories: [
    { category: 'STANDARD', label: 's', description: '' },
    { category: 'EXEMPT', label: 'e', description: '' },
  ],
  rates: [{ category: 'STANDARD', rateBasisPoints: 1000, validFrom: '2020-01-01', validTo: null, legalReference: 'test' }],
  units: [],
  untaxedCategories: ['EXEMPT'],
  rounding: { level: 'TOTAL_PER_RATE', mode: 'HALF_UP', note: '' },
};

describe('tax engine', () => {
  it('allocates exactly, by largest remainder', () => {
    expect(allocate(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(allocate(100, [50, 30, 20])).toEqual([50, 30, 20]);
    expect(allocate(7, [0, 0])).toEqual([7, 0]);
    expect(allocate(0, [5, 5])).toEqual([0, 0]);
    expect(allocate(1, [2n ** 70n, 1n])).toEqual([1, 0]);
  });

  it('totals always add up: net + tax = total, lines sum to the order', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rnd = (n: number) => ((seed * 9301 + n * 49297) % 233280) % 100000;
      const lines = Array.from({ length: 1 + (seed % 7) }, (_, i) => ({
        id: `l${i}`,
        quantity: 1 + (rnd(i) % 4),
        unitPriceMinor: 1 + rnd(i + 11),
        priceMode: (rnd(i + 3) % 2 ? 'INCLUSIVE' : 'EXCLUSIVE') as 'INCLUSIVE' | 'EXCLUSIVE',
        taxCategory: (rnd(i + 5) % 5 === 0 ? 'EXEMPT' : 'STANDARD') as 'STANDARD' | 'EXEMPT',
      }));
      const r = calculateOrder(PACK, { date: '2026-01-01', lines, orderDiscount: { type: 'PERCENT', basisPoints: seed % 3000 } });
      expect(r.netMinor + r.taxMinor).toBe(r.totalMinor);
      for (const l of r.lines) expect(l.netMinor + l.taxMinor).toBe(l.totalMinor);
      expect(r.breakdown.reduce((s, b) => s + b.taxMinor, 0)).toBe(r.taxMinor);
      expect(r.lines.every((l) => l.taxMinor >= 0 && l.netMinor >= 0)).toBe(true);
    }
  });

  it('refuses bad input instead of guessing', () => {
    const ok = { id: 'a', quantity: 1, unitPriceMinor: 100, priceMode: 'INCLUSIVE' as const, taxCategory: 'STANDARD' as const };
    expect(() => calculateOrder(PACK, { date: '2026-01-01', lines: [{ ...ok, quantity: 0 }] })).toThrow(/quantity/);
    expect(() => calculateOrder(PACK, { date: '2026-01-01', lines: [{ ...ok, unitPriceMinor: 1.5 }] })).toThrow(/whole number/);
    expect(() => calculateOrder(PACK, { date: '2026-01-01', lines: [{ ...ok, lineDiscountMinor: 101 }] })).toThrow(/discount/);
    expect(() => calculateOrder(PACK, { date: '2026-01-01', lines: [ok], orderDiscount: { type: 'AMOUNT', amountMinor: 101 } })).toThrow(/discount/);
    expect(() => calculateOrder(PACK, { date: '2026-01-01', lines: [ok], orderDiscount: { type: 'PERCENT', basisPoints: 10001 } })).toThrow(/percent/);
  });

  it('a 100% discount leaves nothing to pay and no tax', () => {
    const r = calculateOrder(PACK, {
      date: '2026-01-01',
      lines: [{ id: 'a', quantity: 2, unitPriceMinor: 1234, priceMode: 'EXCLUSIVE', taxCategory: 'STANDARD' }],
      orderDiscount: { type: 'PERCENT', basisPoints: 10000 },
    });
    expect(r).toMatchObject({ netMinor: 0, taxMinor: 0, totalMinor: 0, discountMinor: 2468 });
  });
});

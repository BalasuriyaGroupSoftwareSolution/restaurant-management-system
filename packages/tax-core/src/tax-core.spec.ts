import { describe, expect, it } from 'vitest';
import { formatMinor, parseToMinor, rateOn, TaxCategory, TaxPackRegistry, validatePack, type CountryTaxPack } from './index.js';

const pack: CountryTaxPack = {
  receiptNotice: { lines: ['Not a tax invoice'], source: 'test' },
  countryCode: 'XX',
  currencyCode: 'XXX',
  currencyDecimals: 2,
  timeZone: 'UTC',
  version: 'test-1',
  taxName: 'VAT',
  categories: [
    { category: TaxCategory.STANDARD, label: 'Standard', description: '' },
    { category: TaxCategory.EXEMPT, label: 'Exempt', description: '' },
  ],
  rates: [
    { category: TaxCategory.STANDARD, rateBasisPoints: 1500, validFrom: '2020-01-01', validTo: '2023-12-31', legalReference: 'old' },
    { category: TaxCategory.STANDARD, rateBasisPoints: 1800, validFrom: '2024-01-01', validTo: null, legalReference: 'new' },
  ],
  units: [{ code: 'EACH', label: 'Each' }],
};

describe('rateOn', () => {
  it('picks the rate valid on the date, including the boundary days', () => {
    expect(rateOn(pack, TaxCategory.STANDARD, '2023-12-31').rateBasisPoints).toBe(1500);
    expect(rateOn(pack, TaxCategory.STANDARD, '2024-01-01').rateBasisPoints).toBe(1800);
  });

  it('refuses to guess when no rate exists', () => {
    expect(() => rateOn(pack, TaxCategory.STANDARD, '2019-06-01')).toThrow();
    expect(() => rateOn(pack, TaxCategory.EXEMPT, '2024-06-01')).toThrow();
  });
});

describe('validatePack', () => {
  it('accepts a clean pack and reports overlaps', () => {
    expect(validatePack(pack)).toEqual([]);
    const broken = { ...pack, rates: [...pack.rates, { ...pack.rates[1]!, validFrom: '2025-01-01' }] };
    expect(validatePack(broken).join()).toContain('overlap');
  });
});

describe('money', () => {
  it('parses and formats minor units exactly', () => {
    expect(parseToMinor('1,250.50', 2)).toBe(125050);
    expect(parseToMinor('12', 2)).toBe(1200);
    expect(parseToMinor('0.1', 2)).toBe(10);
    expect(() => parseToMinor('1.005', 2)).toThrow();
    expect(formatMinor(125050, 2)).toBe('1,250.50');
  });
});

describe('TaxPackRegistry', () => {
  it('finds packs by country, case-insensitively', () => {
    const registry = new TaxPackRegistry().register(pack);
    expect(registry.require('xx')).toBe(pack);
    expect(registry.get('LK')).toBeUndefined();
  });
});

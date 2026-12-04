import { describe, expect, it } from 'vitest';
import { rateOn, TaxCategory, validatePack } from '@dineflow/tax-core';
import { LK_GOLDEN_CASES, runGoldenCase, SRI_LANKA_PACK } from './index.js';

describe('Sri Lanka pack', () => {
  it('is internally consistent', () => {
    expect(validatePack(SRI_LANKA_PACK)).toEqual([]);
  });

  it('uses 18% standard VAT from 1 January 2024', () => {
    expect(rateOn(SRI_LANKA_PACK, TaxCategory.STANDARD, '2024-01-01').rateBasisPoints).toBe(1800);
    expect(rateOn(SRI_LANKA_PACK, TaxCategory.STANDARD, '2026-12-05').rateBasisPoints).toBe(1800);
  });

  it('has no rate before the first recorded one, rather than guessing', () => {
    expect(() => rateOn(SRI_LANKA_PACK, TaxCategory.STANDARD, '2023-12-31')).toThrow();
  });

  it('uses LKR with 2 decimals in Asia/Colombo', () => {
    expect(SRI_LANKA_PACK).toMatchObject({ currencyCode: 'LKR', currencyDecimals: 2, timeZone: 'Asia/Colombo' });
  });

  describe('golden cases (also run by the API and the POS)', () => {
    for (const c of LK_GOLDEN_CASES) {
      it(`${c.name}: ${c.why}`, () => {
        const { actual, expected } = runGoldenCase(SRI_LANKA_PACK, c);
        expect(actual).toEqual(expected);
      });
    }
  });
});

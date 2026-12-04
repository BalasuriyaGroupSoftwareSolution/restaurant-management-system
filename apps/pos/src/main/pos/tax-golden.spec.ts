import { LK_GOLDEN_CASES, runGoldenCase } from '@dineflow/tax-country-lk';
import { POS_TAX_PACKS } from './tax-packs.js';

/** The till must give the same numbers as the cloud for every golden case (the API runs the same list). */
describe('Sri Lanka golden tax cases on the POS', () => {
  const pack = POS_TAX_PACKS.get('LK')!;
  for (const c of LK_GOLDEN_CASES) {
    it(c.name, () => {
      const { actual, expected } = runGoldenCase(pack, c);
      expect(actual).toEqual(expected);
    });
  }
});

import { LK_GOLDEN_CASES, runGoldenCase } from '@dineflow/tax-country-lk';
import { TAX_PACKS } from './tax-pack.service.js';

/** The cloud must give the same numbers as the till for every golden case (the POS runs the same list). */
describe('Sri Lanka golden tax cases on the API', () => {
  const pack = TAX_PACKS.get('LK')!;
  for (const c of LK_GOLDEN_CASES) {
    it(c.name, () => {
      const { actual, expected } = runGoldenCase(pack, c);
      expect(actual).toEqual(expected);
    });
  }
});

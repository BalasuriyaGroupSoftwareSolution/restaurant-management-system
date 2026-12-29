import { calculateOrder, type CountryTaxPack, type OrderInput } from '@dineflow/tax-core';

/**
 * Golden cases for the Sri Lanka pack: worked out by hand (the working is in
 * each `why`), not copied from the engine's output. The tax-core, API and POS
 * test suites all run them, so the cloud and the till must agree to the cent.
 * Any change to an expected number needs the tax adviser's sign-off.
 */
export interface GoldenCase {
  name: string;
  why: string;
  input: OrderInput;
  expected?: {
    netMinor: number;
    taxMinor: number;
    totalMinor: number;
    discountMinor: number;
    lineTaxMinor?: number[];
    /** Service charge with its tax. */
    serviceChargeMinor?: number;
  };
  expectError?: RegExp;
}

const DATE = '2026-12-04';
const line = (id: string, unitPriceMinor: number, priceMode: 'INCLUSIVE' | 'EXCLUSIVE' = 'INCLUSIVE', extra: Partial<OrderInput['lines'][number]> = {}) => ({
  id,
  quantity: 1,
  unitPriceMinor,
  priceMode,
  taxCategory: 'STANDARD' as const,
  ...extra,
});

export const LK_GOLDEN_CASES: readonly GoldenCase[] = [
  {
    name: 'VAT-inclusive price',
    why: '1,180.00 incl. 18%: tax = 1,180.00 x 18/118 = 180.00',
    input: { date: DATE, lines: [line('a', 118000)] },
    expected: { netMinor: 100000, taxMinor: 18000, totalMinor: 118000, discountMinor: 0 },
  },
  {
    name: 'VAT-exclusive price',
    why: '1,000.00 + 18% = 180.00 tax, 1,180.00 total',
    input: { date: DATE, lines: [line('a', 100000, 'EXCLUSIVE')] },
    expected: { netMinor: 100000, taxMinor: 18000, totalMinor: 118000, discountMinor: 0 },
  },
  {
    name: 'Quantity and rounding half up',
    why: '2 x 1,250.00 = 2,500.00 incl.; tax = 2,500 x 18/118 = 381.3559 -> 381.36',
    input: { date: DATE, lines: [line('a', 125000, 'INCLUSIVE', { quantity: 2 })] },
    expected: { netMinor: 211864, taxMinor: 38136, totalMinor: 250000, discountMinor: 0 },
  },
  {
    name: 'Rounded once on the total, not per line',
    why: '3 lines of 100.00 incl.: each 15.254 exact. Per line would be 15.25 x 3 = 45.75; on the total 300 x 18/118 = 45.7627 -> 45.76. The extra cent goes to the first line.',
    input: { date: DATE, lines: [line('a', 10000), line('b', 10000), line('c', 10000)] },
    expected: { netMinor: 25424, taxMinor: 4576, totalMinor: 30000, discountMinor: 0, lineTaxMinor: [1526, 1525, 1525] },
  },
  {
    name: 'Inclusive and exclusive lines in one order',
    why: '590.00 incl. -> tax 90.00; 500.00 excl. -> tax 90.00; total tax 180.00, total 1,180.00',
    input: { date: DATE, lines: [line('a', 59000), line('b', 50000, 'EXCLUSIVE')] },
    expected: { netMinor: 100000, taxMinor: 18000, totalMinor: 118000, discountMinor: 0, lineTaxMinor: [9000, 9000] },
  },
  {
    name: 'Line discount before tax',
    why: '1,000.00 incl. less 100.00 = 900.00; tax = 900 x 18/118 = 137.2881 -> 137.29',
    input: { date: DATE, lines: [line('a', 100000, 'INCLUSIVE', { lineDiscountMinor: 10000 })] },
    expected: { netMinor: 76271, taxMinor: 13729, totalMinor: 90000, discountMinor: 10000 },
  },
  {
    name: 'Order discount 10% spread over lines',
    why: '600.00 + 400.00 incl., 10% off = 60.00 + 40.00; 900.00 left; tax 137.29',
    input: { date: DATE, lines: [line('a', 60000), line('b', 40000)], orderDiscount: { type: 'PERCENT', basisPoints: 1000 } },
    expected: { netMinor: 76271, taxMinor: 13729, totalMinor: 90000, discountMinor: 10000 },
  },
  {
    name: 'Order discount amount that does not divide evenly',
    why: '3 x 100.00 incl., 3.33 off -> 1.11 each; 296.67 left; tax = 296.67 x 18/118 = 45.2547 -> 45.25',
    input: { date: DATE, lines: [line('a', 10000), line('b', 10000), line('c', 10000)], orderDiscount: { type: 'AMOUNT', amountMinor: 333 } },
    expected: { netMinor: 25142, taxMinor: 4525, totalMinor: 29667, discountMinor: 333 },
  },
  {
    name: 'Standard, zero-rated and exempt in one order',
    why: '1,180.00 standard incl. (tax 180.00) + 500.00 zero-rated (tax 0) + 300.00 exempt excl. (no tax added)',
    input: {
      date: DATE,
      lines: [
        line('a', 118000),
        line('b', 50000, 'INCLUSIVE', { taxCategory: 'ZERO_RATED' }),
        line('c', 30000, 'EXCLUSIVE', { taxCategory: 'EXEMPT' }),
      ],
    },
    expected: { netMinor: 180000, taxMinor: 18000, totalMinor: 198000, discountMinor: 0, lineTaxMinor: [18000, 0, 0] },
  },
  {
    name: 'Exactly half a cent rounds up',
    why: '0.25 excl. x 18% = 0.045 -> 0.05',
    input: { date: DATE, lines: [line('a', 25, 'EXCLUSIVE')] },
    expected: { netMinor: 25, taxMinor: 5, totalMinor: 30, discountMinor: 0 },
  },
  {
    name: 'Service charge 10% on a VAT-inclusive price',
    why: '1,180.00 incl. + 10% = 118.00 incl.; 1,298.00 to pay; tax = 1,298 x 18/118 = 198.00',
    input: { date: DATE, serviceChargeBasisPoints: 1000, lines: [line('a', 118000)] },
    expected: { netMinor: 110000, taxMinor: 19800, totalMinor: 129800, discountMinor: 0, lineTaxMinor: [18000], serviceChargeMinor: 11800 },
  },
  {
    name: 'Service charge 10% on a VAT-exclusive price',
    why: '1,000.00 + 100.00 service = 1,100.00; tax 198.00; total 1,298.00, the same as the inclusive case. The charge with its tax is 118.00',
    input: { date: DATE, serviceChargeBasisPoints: 1000, lines: [line('a', 100000, 'EXCLUSIVE')] },
    expected: { netMinor: 110000, taxMinor: 19800, totalMinor: 129800, discountMinor: 0, serviceChargeMinor: 11800 },
  },
  {
    name: 'Service charge is worked out after the discount',
    why: '1,000.00 incl. less 10% = 900.00; service 90.00; 990.00 to pay; tax = 990 x 18/118 = 151.0169 -> 151.02',
    input: { date: DATE, serviceChargeBasisPoints: 1000, lines: [line('a', 100000)], orderDiscount: { type: 'PERCENT', basisPoints: 1000 } },
    expected: { netMinor: 83898, taxMinor: 15102, totalMinor: 99000, discountMinor: 10000, serviceChargeMinor: 9000 },
  },
  {
    name: 'Service charge follows the VAT of the items',
    why: '1,180.00 standard + 300.00 exempt, 5%: 59.00 with VAT + 15.00 without; tax = (1,180 + 59) x 18/118 = 189.00; total 1,554.00',
    input: { date: DATE, serviceChargeBasisPoints: 500, lines: [line('a', 118000), line('b', 30000, 'INCLUSIVE', { taxCategory: 'EXEMPT' })] },
    expected: { netMinor: 136500, taxMinor: 18900, totalMinor: 155400, discountMinor: 0, serviceChargeMinor: 7400 },
  },
  {
    name: 'Service charge of 0% changes nothing',
    why: 'The same as the first case: 1,180.00 to pay, 180.00 tax',
    input: { date: DATE, serviceChargeBasisPoints: 0, lines: [line('a', 118000)] },
    expected: { netMinor: 100000, taxMinor: 18000, totalMinor: 118000, discountMinor: 0, serviceChargeMinor: 0 },
  },
  {
    name: 'Service charge above 30% is refused',
    why: 'Far above any usual rate, so it is a typing mistake (100 for 10)',
    input: { date: DATE, serviceChargeBasisPoints: 10000, lines: [line('a', 118000)] },
    expectError: /Service charge must be 0-30%/,
  },
  {
    name: 'No rate before the pack starts',
    why: 'The pack has no STANDARD rate before 1 Jan 2024; the engine refuses rather than using 0%',
    input: { date: '2023-12-31', lines: [line('a', 10000)] },
    expectError: /expected one STANDARD rate on 2023-12-31/,
  },
];

/**
 * Runs one golden case and returns what it produced next to what was
 * expected, in the same shape, so any test runner can compare them with toEqual.
 */
export function runGoldenCase(pack: CountryTaxPack, c: GoldenCase): { actual: unknown; expected: unknown } {
  if (c.expectError) {
    try {
      calculateOrder(pack, c.input);
      return { actual: 'no error', expected: String(c.expectError) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { actual: c.expectError.test(message) ? String(c.expectError) : message, expected: String(c.expectError) };
    }
  }
  const r = calculateOrder(pack, c.input);
  const e = c.expected!;
  const actual: Record<string, unknown> = { netMinor: r.netMinor, taxMinor: r.taxMinor, totalMinor: r.totalMinor, discountMinor: r.discountMinor };
  if (e.lineTaxMinor) actual.lineTaxMinor = r.lines.map((l) => l.taxMinor);
  if (e.serviceChargeMinor !== undefined) actual.serviceChargeMinor = r.serviceCharge?.totalMinor ?? 0;
  return { actual, expected: e };
}

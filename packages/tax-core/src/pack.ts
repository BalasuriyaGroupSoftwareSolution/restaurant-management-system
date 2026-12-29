import type { TaxCategory } from './categories.js';
import type { DocumentRules } from './documents.js';

/**
 * One tax rate for one category, valid from a date. Rates are never edited:
 * a change is a new entry with a new start date, so old documents keep theirs.
 */
export interface TaxRateEntry {
  category: TaxCategory;
  /** Rate in basis points: 1800 = 18%. Integers avoid floating-point errors. */
  rateBasisPoints: number;
  /** First day it applies, as YYYY-MM-DD in the country's time zone. */
  validFrom: string;
  /** Last day it applies, inclusive; null while it is current. */
  validTo: string | null;
  /** Where the rate comes from, so a reviewer can check it. */
  legalReference: string;
}

export interface UnitDefinition {
  /** Stored on menu items and printed on documents, e.g. "PLATE". */
  code: string;
  label: string;
}

export interface CategoryDefinition {
  category: TaxCategory;
  label: string;
  description: string;
}

/**
 * Everything a country needs to define. Stage 3 uses the data parts;
 * calculation and document rules are added to packs in Stages 6 and 10.
 */
export interface CountryTaxPack {
  countryCode: string;
  currencyCode: string;
  /** Number of decimals in the currency (LKR: 2). Amounts are stored in minor units. */
  currencyDecimals: number;
  timeZone: string;
  /** Bumped whenever a rule changes; documents record the version they used. */
  version: string;
  taxName: string;
  categories: readonly CategoryDefinition[];
  rates: readonly TaxRateEntry[];
  units: readonly UnitDefinition[];
  /** Categories that carry no tax and need no rate (exempt, out of scope). */
  untaxedCategories: readonly TaxCategory[];
  /**
   * Tax on a service charge the restaurant adds to the bill. AS_ITEMS: each
   * part of the charge is taxed like the items it was worked out on; or one
   * category for the whole charge. A country without this rule cannot add a
   * service charge. `note` says where the rule comes from.
   */
  serviceCharge?: { tax: 'AS_ITEMS' | TaxCategory; note: string };
  /**
   * How tax is rounded to the currency's minor unit. TOTAL_PER_RATE = tax is
   * worked out exactly on the total of each rate and rounded once (half up);
   * line amounts are then shares of that total. Confirm per country with a tax adviser.
   */
  rounding: { level: 'TOTAL_PER_RATE'; mode: 'HALF_UP'; note: string };
  /**
   * Printed at the bottom of every till receipt. A receipt is never a tax
   * invoice; the country decides the exact words. `source` says where they come from.
   */
  receiptNotice: { lines: readonly string[]; source: string };
  /**
   * Rules for the documents the cloud issues (tax invoices, credit notes,
   * commercial invoices): numbering, required words, date format, TIN check.
   * A country without them cannot issue tax documents in DineFlow.
   */
  documents?: DocumentRules;
}

/**
 * The rate in force for a category on a date (YYYY-MM-DD). Throws if the pack
 * has no rate for that date, so a missing rate is never silently treated as 0.
 */
export function rateOn(pack: CountryTaxPack, category: TaxCategory, date: string): TaxRateEntry {
  const matches = pack.rates.filter(
    (r) => r.category === category && r.validFrom <= date && (r.validTo === null || date <= r.validTo),
  );
  if (matches.length !== 1) {
    throw new Error(
      `${pack.countryCode} pack ${pack.version}: expected one ${category} rate on ${date}, found ${matches.length}`,
    );
  }
  return matches[0]!;
}

/** Checks a pack's own data: known categories, no overlapping periods, valid units. */
export function validatePack(pack: CountryTaxPack): string[] {
  const problems: string[] = [];
  const categories = new Set(pack.categories.map((c) => c.category));
  for (const rate of pack.rates) {
    if (!categories.has(rate.category)) problems.push(`rate for undeclared category ${rate.category}`);
    if (!Number.isInteger(rate.rateBasisPoints) || rate.rateBasisPoints < 0) {
      problems.push(`${rate.category} rate ${rate.rateBasisPoints} is not a whole number of basis points`);
    }
    if (rate.validTo !== null && rate.validTo < rate.validFrom) {
      problems.push(`${rate.category} rate ends before it starts`);
    }
    if (!rate.legalReference.trim()) problems.push(`${rate.category} rate has no legal reference`);
  }
  for (const category of categories) {
    const periods = pack.rates
      .filter((r) => r.category === category)
      .sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    for (let i = 1; i < periods.length; i++) {
      const prev = periods[i - 1]!;
      if (prev.validTo === null || prev.validTo >= periods[i]!.validFrom) {
        problems.push(`${category} rates overlap from ${periods[i]!.validFrom}`);
      }
    }
  }
  const unitCodes = pack.units.map((u) => u.code);
  if (new Set(unitCodes).size !== unitCodes.length) problems.push('duplicate unit codes');
  return problems;
}

/**
 * Taxpayer identification number (TIN) formats, per country.
 *
 * Only countries with a rule from an official source are listed. A country that
 * is not listed accepts any non-empty value up to 30 characters, and the country
 * tax module (added in Stage 6) can tighten it.
 */

export interface TaxIdRule {
  pattern: RegExp;
  description: string;
  source: string;
}

export const TAX_ID_RULES: Readonly<Record<string, TaxIdRule>> = {
  LK: {
    pattern: /^\d{9}$/,
    description: 'Sri Lanka TIN: 9 digits, as shown on the VAT registration certificate',
    source: 'Gazette Extraordinary 2481/22 and IRD Circular SEC/2026/E/03',
  },
};

const FALLBACK_PATTERN = /^[A-Za-z0-9-]{1,30}$/;

/** Removes spaces and dashes people often type, e.g. "123 456 789" becomes "123456789". */
export function normalizeTaxId(value: string): string {
  return value.replace(/[\s-]/g, '');
}

export function isValidTaxId(countryCode: string, value: string): boolean {
  const rule = TAX_ID_RULES[countryCode.toUpperCase()];
  const normalized = normalizeTaxId(value);
  return rule ? rule.pattern.test(normalized) : FALLBACK_PATTERN.test(normalized);
}

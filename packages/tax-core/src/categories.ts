/**
 * Tax categories every country pack maps its own rules onto. A menu item has
 * exactly one category; the pack decides the rate for it on a given date.
 */
export const TaxCategory = {
  /** Taxed at the standard rate. */
  STANDARD: 'STANDARD',
  /** Taxable, at 0%. Still reported (Sri Lanka: VAT Schedule 7). */
  ZERO_RATED: 'ZERO_RATED',
  /** Not taxed by law; reported as exempt. */
  EXEMPT: 'EXEMPT',
  /** Outside the tax entirely (for example a deposit or a tip passed to staff). */
  OUT_OF_SCOPE: 'OUT_OF_SCOPE',
} as const;
export type TaxCategory = (typeof TaxCategory)[keyof typeof TaxCategory];

export const ALL_TAX_CATEGORIES: readonly TaxCategory[] = Object.values(TaxCategory);

/** Whether a price typed in the dashboard already includes tax. */
export const PriceMode = {
  /** The price the customer pays, tax included (usual for restaurants). */
  INCLUSIVE: 'INCLUSIVE',
  /** Tax is added on top of this price. */
  EXCLUSIVE: 'EXCLUSIVE',
} as const;
export type PriceMode = (typeof PriceMode)[keyof typeof PriceMode];

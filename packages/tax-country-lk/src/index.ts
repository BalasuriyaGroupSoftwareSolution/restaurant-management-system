import { TaxCategory, type CountryTaxPack } from '@dineflow/tax-core';
import { LK_DOCUMENT_RULES } from './documents.js';

/**
 * Sri Lanka country pack.
 *
 * Sources (see the DineFlow IRD research doc for links and dates checked):
 * - Standard VAT rate 18% from 1 January 2024: IRD VAT page.
 * - Categories follow the VAT Act's treatment of standard-rated, zero-rated
 *   (reported in VAT Schedule 7) and exempt supplies.
 * Rates are data with start dates. When IRD changes a rate, add a new entry
 * and bump `version`; never edit an old entry.
 */
export const SRI_LANKA_PACK: CountryTaxPack = {
  countryCode: 'LK',
  currencyCode: 'LKR',
  currencyDecimals: 2,
  timeZone: 'Asia/Colombo',
  version: 'lk-2026.12.1',
  documents: LK_DOCUMENT_RULES,
  taxName: 'VAT',
  receiptNotice: {
    lines: ['This is not a tax invoice.', 'VAT registered? Ask for a VAT tax invoice.'],
    source:
      'VAT Act s.20(6)(a): an invoice to a person who is not registered shows the total including tax and says it is not a tax invoice. ' +
      'Whether VAT may be shown separately on it is open (IRD question Q4), so it is not shown.',
  },
  categories: [
    {
      category: TaxCategory.STANDARD,
      label: 'VAT standard rate',
      description: 'Most food and drink sold by a VAT-registered restaurant',
    },
    {
      category: TaxCategory.ZERO_RATED,
      label: 'VAT zero-rated',
      description: 'Taxable at 0%; only where the law zero-rates the supply',
    },
    {
      category: TaxCategory.EXEMPT,
      label: 'VAT exempt',
      description: 'Supplies the VAT Act exempts; confirm with your tax adviser',
    },
    {
      category: TaxCategory.OUT_OF_SCOPE,
      label: 'Outside VAT',
      description: 'Not a supply for VAT, e.g. a refundable deposit',
    },
  ],
  rates: [
    {
      category: TaxCategory.STANDARD,
      rateBasisPoints: 1800,
      validFrom: '2024-01-01',
      validTo: null,
      legalReference: 'IRD Sri Lanka, VAT: standard rate 18% with effect from 1 January 2024',
    },
    {
      category: TaxCategory.ZERO_RATED,
      rateBasisPoints: 0,
      validFrom: '2002-08-01',
      validTo: null,
      legalReference: 'VAT Act No. 14 of 2002, zero-rated supplies',
    },
  ],
  units: [
    { code: 'EACH', label: 'Each' },
    { code: 'PORTION', label: 'Portion' },
    { code: 'PLATE', label: 'Plate' },
    { code: 'CUP', label: 'Cup' },
    { code: 'GLASS', label: 'Glass' },
    { code: 'BOTTLE', label: 'Bottle' },
    { code: 'KG', label: 'Kilogram' },
    { code: 'G', label: 'Gram' },
    { code: 'L', label: 'Litre' },
    { code: 'ML', label: 'Millilitre' },
  ],
  untaxedCategories: [TaxCategory.EXEMPT, TaxCategory.OUT_OF_SCOPE],
  serviceCharge: {
    tax: 'AS_ITEMS',
    note:
      'Assumption, not confirmed: the service charge is treated as part of the price of the meal, so it carries the same VAT as the items. ' +
      'No IRD ruling on this has been checked. The tax adviser must confirm it before VAT tax invoices with a service charge are issued.',
  },
  rounding: {
    level: 'TOTAL_PER_RATE',
    mode: 'HALF_UP',
    note:
      'IRD has not published a rounding rule (open question Q10). Until it does: tax per rate on the total, ' +
      'rounded half up to 2 decimals. Confirm with the tax adviser before VAT tax invoices are enabled.',
  },
};

/**
 * Exempt and out-of-scope items have no rate on purpose: rateOn() throws for
 * them, and the calculation in Stage 6 treats them as untaxed without a rate.
 */
export const UNTAXED_CATEGORIES = SRI_LANKA_PACK.untaxedCategories;

export { LK_GOLDEN_CASES, runGoldenCase, type GoldenCase } from './golden.js';
export { LK_DOCUMENT_RULES } from './documents.js';
export { RamisStubAdapter, dineflowFilingCsv } from './ramis.js';

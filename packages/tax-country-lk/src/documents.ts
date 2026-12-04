import { TaxCategory, TaxDocumentType, type DocumentRules } from '@dineflow/tax-core';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;

/** QQQQ suffix per document type. Tax invoices use the branch's code as it is. */
const SERIES_SUFFIX: Record<TaxDocumentType, string> = {
  TAX_INVOICE: '',
  CREDIT_NOTE: 'CN',
  DEBIT_NOTE: 'DN',
  COMMERCIAL_INVOICE: '',
};

/** YYMMM_QQQQ_XXXXX (Gazette 2481/22, section 4.1a). */
const IRD_SERIAL = new RegExp(`^\\d{2}(${MONTHS.join('|')})_[A-Za-z0-9]{1,15}_\\d+$`);
const COMMERCIAL = /^CI-[A-Za-z0-9]{1,15}-\d{6,}$/;

const isIrdSeries = (type: TaxDocumentType) => type !== TaxDocumentType.CommercialInvoice;

/**
 * Sri Lanka document rules. Confirmed rules cite their source; where IRD has
 * not answered (question numbers from the DineFlow IRD research doc), the
 * cautious choice is used and named here, so the adviser can review it.
 */
export const LK_DOCUMENT_RULES: DocumentRules = {
  titles: {
    TAX_INVOICE: 'TAX INVOICE',
    CREDIT_NOTE: 'CREDIT NOTE',
    DEBIT_NOTE: 'DEBIT NOTE',
    COMMERCIAL_INVOICE: 'INVOICE',
  },
  notices: {
    COMMERCIAL_INVOICE: ['This is not a tax invoice.'],
  },

  tinProblem(tin) {
    return /^\d{9}$/.test(tin) ? null : 'A Sri Lankan TIN is 9 digits';
  },

  seriesCode(type, branchSeriesCode) {
    const code = `${branchSeriesCode}${SERIES_SUFFIX[type]}`.toUpperCase();
    if (!/^[A-Z0-9]{1,15}$/.test(code)) {
      throw new Error(`Series code ${code} must be 1 to 15 letters or digits; shorten the branch's invoice series code`);
    }
    return code;
  },

  formatNumber(type, { seriesCode, seq, issueDate }) {
    if (!Number.isSafeInteger(seq) || seq < 1) throw new Error(`Document counter ${seq} is not a positive whole number`);
    if (!isIrdSeries(type)) return `CI-${seriesCode}-${String(seq).padStart(6, '0')}`;
    const [year, month] = issueDate.split('-');
    const number = `${year!.slice(2)}${MONTHS[Number(month) - 1]}_${seriesCode}_${String(seq).padStart(5, '0')}`;
    const problem = this.numberProblem(type, number);
    if (problem) throw new Error(problem);
    return number;
  },

  numberProblem(type, n) {
    if (!isIrdSeries(type)) return COMMERCIAL.test(n) ? null : `${n} is not a DineFlow commercial invoice number`;
    if (n.length > 40) return `${n} is longer than 40 characters`;
    if (!IRD_SERIAL.test(n)) return `${n} does not follow YYMMM_QQQQ_XXXXX`;
    return null;
  },

  formatDate(date) {
    const [y, m, d] = date.split('-');
    return `${m}/${d}/${y}`;
  },

  invoiceCategories: [TaxCategory.STANDARD, TaxCategory.ZERO_RATED],
  issueLimitDays: 28,
  requestWarnDays: 3,
  requestEscalateDays: 7,

  sources: {
    format:
      'Gazette 2481/22, section 4.1a: YYMMM_QQQQ_XXXXX; YY = last two digits of the year of issue, MMM = first three letters of the month, ' +
      'QQQQ = 1 to 15 letters or digits, XXXXX = digits, continuous; at most 40 characters, no spaces.',
    fields:
      'Gazette 2481/22: the words TAX INVOICE; supplier and purchaser TIN, name and address; serial number; date of invoice and date of supply ' +
      '(MM/DD/YYYY); description, quantity with unit; value excluding VAT, VAT, total in LKR to 2 decimals.',
    issueLimit: 'VAT Act s.20(1): a tax invoice is issued within 28 days of the supply.',
    series:
      'One central counter per branch in the cloud. A separate QQQQ per terminal is open (Q7) and not used. Monthly restart is open (Q8): never restarts.',
    creditNotes:
      'Gazette 2481/22 Schedule 4: an invoice sent to RAMIS is corrected only by a credit or debit note. Particulars under s.25 are open (Q11): ' +
      'DineFlow prints the tax invoice fields plus the original invoice number and the reason.',
    commercialInvoice:
      '"Commercial invoice" is not defined in the Act or gazette (Q3). DineFlow issues it as an invoice with the buyer\'s details marked "This is not a tax invoice", with its own numbering.',
    rounding: 'Open (Q10): VAT per rate on the document total, half up, 2 decimals.',
  },
};

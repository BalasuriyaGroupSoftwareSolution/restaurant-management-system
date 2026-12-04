/**
 * Codes that end up inside invoice numbers.
 *
 * Sri Lanka's invoice number format (Gazette 2481/22) is YYMMM_QQQQ_XXXXX, where
 * QQQQ is an alphanumeric code of 1 to 15 characters and the whole number is at
 * most 40 characters with no spaces (Confirmed, Gazette 2481/22 section 4.1a).
 * Tax invoices are numbered only in the cloud, so the QQQQ code belongs to the
 * branch, not to a POS terminal.
 */

/** Branch code: 1 to 6 uppercase letters or digits, e.g. "BR03" or "COL1". */
export const BRANCH_CODE_PATTERN = /^[A-Z0-9]{1,6}$/;

/** Terminal code within a branch: 1 to 4 uppercase letters or digits, e.g. "T1". */
export const TERMINAL_CODE_PATTERN = /^[A-Z0-9]{1,4}$/;

/** Invoice series code (the QQQQ part): 1 to 15 uppercase letters or digits. */
export const INVOICE_SERIES_CODE_PATTERN = /^[A-Z0-9]{1,15}$/;

export const INVOICE_SERIES_CODE_MAX_LENGTH = 15;

export function isValidBranchCode(code: string): boolean {
  return BRANCH_CODE_PATTERN.test(code);
}

export function isValidTerminalCode(code: string): boolean {
  return TERMINAL_CODE_PATTERN.test(code);
}

export function isValidInvoiceSeriesCode(code: string): boolean {
  return INVOICE_SERIES_CODE_PATTERN.test(code);
}

/** Upper-cases and trims a code typed by a user, so "br03 " becomes "BR03". */
export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * Default invoice series code (QQQQ) for a branch's tax invoices: the branch
 * code itself, e.g. "BR03". DineFlow uses one central sequence per branch, not
 * one per terminal, until IRD confirms per-terminal codes (question Q7).
 * Other document types get their own codes in Stage 10 (e.g. BR03CN).
 */
export function defaultInvoiceSeriesCode(branchCode: string): string {
  const branch = normalizeCode(branchCode);
  if (!isValidBranchCode(branch)) {
    throw new Error(`Invalid branch code "${branchCode}"`);
  }
  return branch;
}

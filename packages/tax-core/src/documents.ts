import type { TaxCategory } from './categories.js';

/**
 * Documents the cloud issues from a sale (Stage 10). The till never issues
 * any of these: it prints receipts only.
 */
export const TaxDocumentType = {
  /** A VAT tax invoice to a VAT-registered buyer. Numbered in the country's legal format. */
  TaxInvoice: 'TAX_INVOICE',
  /** Reduces (here: cancels) an issued tax invoice. The only way to correct one. */
  CreditNote: 'CREDIT_NOTE',
  /** Increases an issued tax invoice. Not issued by DineFlow yet (a restaurant sale is not increased after payment). */
  DebitNote: 'DEBIT_NOTE',
  /** An invoice with the buyer's name for a buyer who is not VAT-registered. Not a tax invoice. */
  CommercialInvoice: 'COMMERCIAL_INVOICE',
} as const;
export type TaxDocumentType = (typeof TaxDocumentType)[keyof typeof TaxDocumentType];

/**
 * A country's rules for the documents above. Kept in the country pack, so a
 * second country is a new pack and no shared code changes.
 */
export interface DocumentRules {
  /** Words printed at the top of each document type. */
  titles: Readonly<Record<TaxDocumentType, string>>;
  /** Words printed under the title, e.g. "This is not a tax invoice." */
  notices: Readonly<Partial<Record<TaxDocumentType, readonly string[]>>>;
  /** Returns why a taxpayer number is not valid, or null when it is. */
  tinProblem(tin: string): string | null;
  /** The series code for a document type, from the branch's invoice series code. Throws when it cannot be made. */
  seriesCode(type: TaxDocumentType, branchSeriesCode: string): string;
  /** Builds a document number from the series, the counter and the issue date (YYYY-MM-DD, local). */
  formatNumber(type: TaxDocumentType, p: { seriesCode: string; seq: number; issueDate: string }): string;
  /** Returns why a document number breaks the country's format, or null. */
  numberProblem(type: TaxDocumentType, documentNumber: string): string | null;
  /** A date (YYYY-MM-DD) as the country requires it printed. */
  formatDate(date: string): string;
  /** Categories listed as taxable lines on a tax invoice. Others are shown separately. */
  invoiceCategories: readonly TaxCategory[];
  /** Days after the supply within which a tax invoice must be issued. */
  issueLimitDays: number;
  /** Dashboard warns about a waiting request after this many days, and escalates after the second. */
  requestWarnDays: number;
  requestEscalateDays: number;
  /** Where each rule comes from, and which ones are still open questions. */
  sources: Readonly<Record<string, string>>;
}

/**
 * Sends issued documents to the tax authority (Sri Lanka: RAMIS). Runs only in
 * the cloud. A transport problem (no answer, timeout) must throw, so the
 * document stays queued and is retried; it is never treated as accepted.
 */
export interface FilingAdapter {
  readonly name: string;
  /** False while the authority's interface is not available (spec not published, not configured). */
  readonly enabled: boolean;
  submit(doc: FilingDocument): Promise<FilingResult>;
}

export type FilingResult = { status: 'ACCEPTED'; reference: string } | { status: 'REJECTED'; reason: string };

/** What a filing adapter receives: the issued document, as stored. */
export interface FilingDocument {
  id: string;
  type: TaxDocumentType;
  documentNumber: string;
  /** YYYY-MM-DD in the branch's time zone. */
  issueDate: string;
  supplyDate: string;
  supplier: { tin: string | null; name: string; address: string };
  buyer: { tin: string | null; name: string; address: string };
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
  currencyCode: string;
  relatesToNumber: string | null;
}

/**
 * A stand-in for a tax authority, for tests and demos only. It never talks to
 * a real authority and must never be used in production.
 */
export class FakeFilingAdapter implements FilingAdapter {
  readonly enabled = true;
  mode: 'accept' | 'reject' | 'fail' = 'accept';
  readonly received: FilingDocument[] = [];
  private seq = 0;

  constructor(readonly name = 'Test double') {}

  async submit(doc: FilingDocument): Promise<FilingResult> {
    if (this.mode === 'fail') throw new Error('Test double: no answer');
    this.received.push(doc);
    if (this.mode === 'reject') return { status: 'REJECTED', reason: 'Test double: rejected' };
    return { status: 'ACCEPTED', reference: `FAKE-${++this.seq}` };
  }
}

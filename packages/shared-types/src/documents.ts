/** Documents the cloud issues from a sale (Stage 10). The till prints receipts only. */
export type TaxDocumentKind = 'TAX_INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'COMMERCIAL_INVOICE';

/** Where a document is in its filing with the tax authority (Sri Lanka: RAMIS). */
export const FilingStatus = {
  /** Not a document the authority receives (commercial invoice). */
  NotRequired: 'NOT_REQUIRED',
  /** Waiting to be sent, or sending failed and will be retried. */
  Pending: 'PENDING',
  Accepted: 'ACCEPTED',
  /** Refused by the authority. Never edited: corrected with a credit note. */
  Rejected: 'REJECTED',
  /** Filed by the owner through CSV upload or the e-Service, after the link failed. */
  FiledManually: 'FILED_MANUALLY',
} as const;
export type FilingStatus = (typeof FilingStatus)[keyof typeof FilingStatus];

export const InvoiceRequestStatus = {
  /** The order has not reached the cloud as paid yet, or issuing failed and will be retried. */
  Waiting: 'WAITING',
  Issued: 'ISSUED',
  /** Cannot be issued until someone fixes the cause (shown on the dashboard). */
  Blocked: 'BLOCKED',
  /** The sale was voided or refunded before a document was issued. */
  Cancelled: 'CANCELLED',
} as const;
export type InvoiceRequestStatus = (typeof InvoiceRequestStatus)[keyof typeof InvoiceRequestStatus];

export interface TaxDocumentParty {
  tin: string | null;
  name: string;
  address: string;
}

export interface TaxDocumentLine {
  description: string;
  quantity: number;
  unitCode: string;
  /** Value excluding tax, after discounts. */
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
  rateBasisPoints: number | null;
  taxCategory: string;
}

/** An issued document, ready to print. Never changes after it is issued. */
export interface TaxDocumentView {
  id: string;
  type: TaxDocumentKind;
  documentNumber: string;
  title: string;
  notices: string[];
  /** Dates as the country prints them (Sri Lanka: MM/DD/YYYY). */
  issueDate: string;
  supplyDate: string;
  issuedAt: string;
  supplier: TaxDocumentParty;
  buyer: TaxDocumentParty;
  /** Taxable lines (Sri Lanka: standard and zero-rated). */
  lines: TaxDocumentLine[];
  /** Exempt or out-of-scope items of the same sale, shown separately. */
  otherLines: TaxDocumentLine[];
  breakdown: { rateBasisPoints: number | null; netMinor: number; taxMinor: number }[];
  netMinor: number;
  taxMinor: number;
  totalMinor: number;
  currencyCode: string;
  receiptNo: string;
  relatesToNumber: string | null;
  reason: string | null;
  filingStatus: FilingStatus;
  packVersion: string;
}

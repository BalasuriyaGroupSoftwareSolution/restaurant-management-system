import type { FilingAdapter, FilingDocument, FilingResult } from '@dineflow/tax-core';
import { formatMinor } from '@dineflow/tax-core';
import { LK_DOCUMENT_RULES } from './documents.js';

/**
 * The link to IRD's RAMIS. IRD describes the RAMIS Web API as real-time, but
 * its technical specification is not published, so this adapter is a stub:
 * `enabled` is false and nothing is sent. Issued documents stay PENDING and
 * are filed by the owner through CSV upload or the e-Service, which IRD
 * confirms for records the API could not file (May 2026 notice).
 * Replace this class when IRD publishes the specification.
 */
export class RamisStubAdapter implements FilingAdapter {
  readonly name = 'RAMIS (not connected: IRD has not published the Web API specification)';
  readonly enabled = false;

  async submit(_doc: FilingDocument): Promise<FilingResult> {
    throw new Error('RAMIS Web API is not available yet. File this document by CSV upload or the e-Service.');
  }
}

const COLUMNS = [
  'document_type',
  'document_number',
  'issue_date',
  'supply_date',
  'supplier_tin',
  'buyer_tin',
  'buyer_name',
  'buyer_address',
  'value_excluding_vat',
  'vat',
  'total',
  'currency',
  'relates_to',
] as const;

/** Quotes a CSV cell, and stops spreadsheet apps treating it as a formula. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Issued documents as CSV in DineFlow's own layout. This is NOT IRD's upload
 * template (IRD publishes its own and may change it): use it to fill in or map
 * to that template. Dates are MM/DD/YYYY; amounts in LKR with 2 decimals.
 */
export function dineflowFilingCsv(docs: readonly FilingDocument[]): string {
  const rows = docs.map((d) =>
    [
      d.type,
      d.documentNumber,
      LK_DOCUMENT_RULES.formatDate(d.issueDate),
      LK_DOCUMENT_RULES.formatDate(d.supplyDate),
      d.supplier.tin ?? '',
      d.buyer.tin ?? '',
      d.buyer.name,
      d.buyer.address,
      formatMinor(d.netMinor, 2, 'en-US').replace(/,/g, ''),
      formatMinor(d.taxMinor, 2, 'en-US').replace(/,/g, ''),
      formatMinor(d.totalMinor, 2, 'en-US').replace(/,/g, ''),
      d.currencyCode,
      d.relatesToNumber ?? '',
    ]
      .map(cell)
      .join(','),
  );
  return [COLUMNS.join(','), ...rows].join('\r\n') + '\r\n';
}

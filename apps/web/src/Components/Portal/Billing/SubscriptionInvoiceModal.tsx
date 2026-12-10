import type { SubscriptionInvoiceSummary } from '@dineflow/shared-types';
import { day, money } from '../Platform/platform';

interface Props {
  invoice: SubscriptionInvoiceSummary;
  tenantName: string;
  planName?: string | null;
  paymentInstructions?: string | null;
  onClose: () => void;
}

/**
 * Printable Balasuriya Group B2B subscription invoice / payment receipt.
 * Separate from the restaurant's own IRD tax documents.
 */
export function SubscriptionInvoiceModal({ invoice, tenantName, planName, paymentInstructions, onClose }: Props) {
  return (
    <div className="card subscription-invoice-print" role="dialog" aria-label={`Subscription invoice ${invoice.invoiceNo}`}>
      <div className="subscription-invoice-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <h3>
            Balasuriya Group Software Solutions — Subscription {invoice.status === 'PAID' ? 'Receipt / Invoice' : 'Invoice'}
          </h3>
          <p className="muted">
            Invoice no: <strong>{invoice.invoiceNo}</strong>
            {invoice.vendorInvoiceNo ? ` · Accounting ref: ${invoice.vendorInvoiceNo}` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            Print / Save PDF
          </button>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      <table className="menu-table" style={{ marginTop: '0.75rem' }}>
        <tbody>
          <tr>
            <th>Billed to</th>
            <td>{tenantName}</td>
          </tr>
          <tr>
            <th>Status</th>
            <td>{invoice.status}</td>
          </tr>
          <tr>
            <th>Issued on</th>
            <td>{day(invoice.issuedAt)}</td>
          </tr>
          <tr>
            <th>Due date</th>
            <td>{invoice.dueDate}</td>
          </tr>
          {invoice.paidAt && (
            <tr>
              <th>Paid on</th>
              <td>{day(invoice.paidAt)}</td>
            </tr>
          )}
          <tr>
            <th>Description</th>
            <td>
              DineFlow Cloud {planName ?? ''} subscription ({invoice.periods}{' '}
              {invoice.billingPeriod === 'YEARLY' ? (invoice.periods === 1 ? 'year' : 'years') : invoice.periods === 1 ? 'month' : 'months'})
            </td>
          </tr>
          <tr>
            <th>Service period</th>
            <td>
              {day(invoice.periodStart)} to {day(invoice.periodEnd)}
            </td>
          </tr>
          <tr>
            <th>Total amount</th>
            <td>
              <strong>{money(invoice.amountMinor, invoice.currencyCode)}</strong>
            </td>
          </tr>
          {invoice.note && (
            <tr>
              <th>Note</th>
              <td>{invoice.note}</td>
            </tr>
          )}
        </tbody>
      </table>

      {invoice.status === 'OPEN' && paymentInstructions && (
        <p style={{ marginTop: '0.75rem', whiteSpace: 'pre-line' }}>
          <strong>How to pay:</strong> {paymentInstructions}
        </p>
      )}
    </div>
  );
}

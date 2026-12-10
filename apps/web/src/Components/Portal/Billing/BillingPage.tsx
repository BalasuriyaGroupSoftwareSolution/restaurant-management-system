import { useEffect, useState } from 'react';
import type { SubscriptionInvoiceSummary, TenantBilling } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { day, errorText, limit, money } from '../Platform/platform';
import { StatusBadge } from '../Platform/StatusBadge';
import { SubscriptionInvoiceModal } from './SubscriptionInvoiceModal';
import '../Menu/Menu.scss';

/**
 * Billing: the restaurant owner's view of their DineFlow subscription with
 * Balasuriya Group. Works even while the restaurant is suspended.
 */
export const BillingPage = () => {
  const [error, setError] = useState<string | null>(null);
  const { memberships, tenantId, setTenantId } = useTenantBranch((e) => setError(errorText(e)));
  const [b, setB] = useState<TenantBilling | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<SubscriptionInvoiceSummary | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    dfApi<TenantBilling>('get', '/billing', tenantId)
      .then((r) => live && (setB(r), setError(null), setSelectedInvoice(null)))
      .catch((e: unknown) => live && (setB(null), setError(errorText(e))));
    return () => {
      live = false;
    };
  }, [tenantId]);

  const price = b?.plan ? (b.billingPeriod === 'YEARLY' ? b.plan.yearlyPriceMinor : b.plan.monthlyPriceMinor) : null;
  const next =
    b?.status === 'TRIAL' ? b.trialEndsAt : b?.status === 'ACTIVE' ? b.currentPeriodEnd : b?.status === 'PAST_DUE' ? b.graceEndsAt : null;

  return (
    <main className="container menu-page">
      {memberships.length > 1 && (
        <div className="card menu-toolbar">
          <label>
            Restaurant
            <select value={tenantId ?? ''} onChange={(e) => setTenantId(e.target.value)}>
              {memberships.map((m) => (
                <option key={m.tenant.id} value={m.tenant.id}>
                  {m.tenant.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {error && (
        <div className="menu-error" role="alert">
          {error}
        </div>
      )}
      {b && (
        <>
          <div className="card">
            <h3>
              Your DineFlow plan <StatusBadge status={b.status} />
            </h3>
            {b.plan ? (
              <table className="menu-table">
                <tbody>
                  <tr>
                    <th>Plan</th>
                    <td>
                      {b.plan.name}: {money(price, b.plan.currencyCode)} {b.billingPeriod === 'YEARLY' ? 'a year' : 'a month'}
                    </td>
                  </tr>
                  <tr>
                    <th>Included</th>
                    <td>{b.plan.features.join(', ')}</td>
                  </tr>
                  <tr>
                    <th>You are using</th>
                    <td>
                      {b.usage.branches} of {limit(b.plan.maxBranches)} branches, {b.usage.terminals} of {limit(b.plan.maxTerminals)} tills
                    </td>
                  </tr>
                  {next && (
                    <tr>
                      <th>{b.status === 'TRIAL' ? 'Trial ends' : b.status === 'PAST_DUE' ? 'Pay by' : 'Next payment due'}</th>
                      <td>{day(next)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <p>No plan is set for this restaurant yet. Please contact Balasuriya Group.</p>
            )}
            {(b.status === 'SUSPENDED' || b.status === 'CANCELLED') && (
              <div className="alert alert-error">
                The back office is blocked and your tills are not uploading. Your tills keep selling and saving offline and nothing is
                deleted. Once Balasuriya Group records your payment, everything starts again and the tills upload what they saved.
              </div>
            )}
          </div>

          <div className="card">
            <h3>How to pay</h3>
            <p style={{ whiteSpace: 'pre-line' }}>
              {b.paymentInstructions ?? 'Please contact Balasuriya Group for payment details.'}
            </p>
            <p>Balasuriya Group issues a subscription invoice and payment receipt for your account below.</p>
          </div>

          {selectedInvoice && (
            <SubscriptionInvoiceModal
              invoice={selectedInvoice}
              tenantName={b.tenantName}
              planName={b.plan?.name}
              paymentInstructions={b.paymentInstructions}
              onClose={() => setSelectedInvoice(null)}
            />
          )}

          <div className="card">
            <h3>Invoices</h3>
            <table className="menu-table">
              <thead>
                <tr>
                  <th>Invoice no.</th>
                  <th>Status</th>
                  <th>Amount</th>
                  <th>Due date</th>
                  <th>Covers</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {b.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      <strong>{inv.invoiceNo}</strong>
                      {inv.vendorInvoiceNo ? <div className="muted">Ref: {inv.vendorInvoiceNo}</div> : null}
                    </td>
                    <td>{inv.status}</td>
                    <td>{money(inv.amountMinor, inv.currencyCode)}</td>
                    <td>{inv.dueDate}</td>
                    <td>
                      {day(inv.periodStart)} to {day(inv.periodEnd)}
                    </td>
                    <td>
                      <button type="button" className="btn btn-outline" onClick={() => setSelectedInvoice(inv)}>
                        View / Print
                      </button>
                    </td>
                  </tr>
                ))}
                {b.invoices.length === 0 && (
                  <tr>
                    <td colSpan={6}>No invoices yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h3>Payments</h3>
            <table className="menu-table">
              <thead>
                <tr>
                  <th>Paid on</th>
                  <th>Amount</th>
                  <th>Invoice</th>
                  <th>Covers</th>
                </tr>
              </thead>
              <tbody>
                {b.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{p.paidOn}</td>
                    <td>{money(p.amountMinor, p.currencyCode)}</td>
                    <td>{p.vendorInvoiceNo ?? ''}</td>
                    <td>
                      {day(p.periodStart)} to {day(p.periodEnd)}
                    </td>
                  </tr>
                ))}
                {b.payments.length === 0 && (
                  <tr>
                    <td colSpan={4}>No payments yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
};

export default BillingPage;

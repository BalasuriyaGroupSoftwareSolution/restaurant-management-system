import { useEffect, useState } from 'react';
import type { SubscriptionInvoiceSummary, TenantBilling } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { day, errorText, limit, money } from '../Platform/platform';
import { StatusBadge } from '../Platform/StatusBadge';
import { SubscriptionInvoiceModal } from './SubscriptionInvoiceModal';
import { Building, CalendarClock, CheckCircle2, CreditCard, Monitor } from 'lucide-react';
import { Badge, EmptyState, ErrorBanner, Notice, PageHeader, Panel, StatCard, StatGrid, type Tone } from '../UI/ui';
import '../Menu/Menu.scss';
import '../BackOffice/BackOffice.scss';

/**
 * Billing: the restaurant owner's view of their DineFlow subscription with
 * Balasuriya Group. Works even while the restaurant is suspended.
 */
export const BillingPage = () => {
  const [error, setError] = useState<string | null>(null);
  const { tenantId } = useTenantBranch();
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

  const INVOICE_TONE: Record<string, Tone> = { PAID: 'success', OPEN: 'info', VOID: 'neutral' };

  return (
    <div className="ui-page">
      <PageHeader title="Billing" description="Your DineFlow subscription with Balasuriya Group: plan, invoices and payments." actions={b && <StatusBadge status={b.status} />} />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {b && (
        <>
          {(b.status === 'SUSPENDED' || b.status === 'CANCELLED') && (
            <div className="ui-alert ui-alert-error" role="alert">
              <span>
                The back office is blocked and your tills are not uploading. Your tills keep selling and saving offline and nothing is deleted. Once Balasuriya Group
                records your payment, everything starts again and the tills upload what they saved.
              </span>
            </div>
          )}
          {b.plan ? (
            <StatGrid>
              <StatCard label="Plan" value={b.plan.name} hint={`${money(price, b.plan.currencyCode)} ${b.billingPeriod === 'YEARLY' ? 'a year' : 'a month'}`} icon={CreditCard} />
              <StatCard label="Branches" value={`${b.usage.branches} of ${limit(b.plan.maxBranches)}`} icon={Building} tone="info" />
              <StatCard label="Tills" value={`${b.usage.terminals} of ${limit(b.plan.maxTerminals)}`} icon={Monitor} tone="info" />
              <StatCard
                label={b.status === 'TRIAL' ? 'Trial ends' : b.status === 'PAST_DUE' ? 'Pay by' : 'Next payment due'}
                value={next ? day(next) : '–'}
                icon={CalendarClock}
                tone={b.status === 'PAST_DUE' ? 'danger' : 'success'}
              />
            </StatGrid>
          ) : (
            <Notice tone="warning">No plan is set for this restaurant yet. Please contact Balasuriya Group.</Notice>
          )}

          <div className="ui-grid-2">
            {b.plan && (
              <Panel title="Included in your plan">
                <ul className="billing-features">
                  {b.plan.features.map((f) => (
                    <li key={f}>
                      <CheckCircle2 size={16} />
                      {f}
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            <Panel title="How to pay" description="Balasuriya Group issues a subscription invoice and payment receipt for your account below.">
              <p style={{ whiteSpace: 'pre-line' }}>{b.paymentInstructions ?? 'Please contact Balasuriya Group for payment details.'}</p>
            </Panel>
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

          <Panel title="Invoices" flush>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Invoice no.</th>
                  <th>Status</th>
                  <th className="num">Amount</th>
                  <th>Due date</th>
                  <th>Covers</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {b.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      <span className="strong">{inv.invoiceNo}</span>
                      {inv.vendorInvoiceNo ? <span className="ui-sub">Ref: {inv.vendorInvoiceNo}</span> : null}
                    </td>
                    <td>
                      <Badge tone={INVOICE_TONE[inv.status] ?? 'neutral'}>{inv.status.charAt(0) + inv.status.slice(1).toLowerCase()}</Badge>
                    </td>
                    <td className="num strong">{money(inv.amountMinor, inv.currencyCode)}</td>
                    <td>{day(inv.dueDate)}</td>
                    <td>
                      {day(inv.periodStart)} to {day(inv.periodEnd)}
                    </td>
                    <td className="actions">
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedInvoice(inv)}>
                        View / Print
                      </button>
                    </td>
                  </tr>
                ))}
                {b.invoices.length === 0 && (
                  <tr>
                    <td colSpan={6} className="ui-table-empty">
                      <EmptyState title="No invoices yet" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Panel>

          <Panel title="Payments" flush>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Paid on</th>
                  <th className="num">Amount</th>
                  <th>Reference</th>
                  <th>Covers</th>
                </tr>
              </thead>
              <tbody>
                {b.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{day(p.paidOn)}</td>
                    <td className="num strong">{money(p.amountMinor, p.currencyCode)}</td>
                    <td>{p.vendorInvoiceNo ?? p.reference ?? ''}</td>
                    <td>
                      {day(p.periodStart)} to {day(p.periodEnd)}
                    </td>
                  </tr>
                ))}
                {b.payments.length === 0 && (
                  <tr>
                    <td colSpan={4} className="ui-table-empty">
                      <EmptyState title="No payments yet" />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Panel>
        </>
      )}
    </div>
  );
};

export default BillingPage;

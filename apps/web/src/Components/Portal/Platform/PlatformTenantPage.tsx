import { TenantFeaturesPanel } from '../Modules/TenantFeaturesPanel';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BillingPeriod,
  PlatformRole,
  SubscriptionPaymentMethod,
  type SubscriptionInvoiceSummary,
  type SubscriptionStatus,
} from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { SubscriptionInvoiceModal } from '../Billing/SubscriptionInvoiceModal';
import { day, dayTime, errorText, limit, money, toMinor, usePlatformMe } from './platform';
import { StatusBadge } from './StatusBadge';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '../UI/ui';
import '../Menu/Menu.scss';

interface Plan {
  id: string;
  code: string;
  name: string;
  currencyCode: string;
  monthlyPriceMinor: number;
  yearlyPriceMinor: number;
  maxBranches: number | null;
  maxTerminals: number | null;
  active: boolean;
}

interface Detail {
  tenant: { id: string; name: string; slug: string; status: string; countryCode: string; createdAt: string };
  subscription: {
    status: SubscriptionStatus;
    billingPeriod: BillingPeriod;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
    graceEndsAt: string | null;
    plan: Plan;
  } | null;
  usage: { branches: number; terminals: number };
  branches: { id: string; code: string; name: string; address: string; active: boolean }[];
  tills: { id: string; code: string; name: string; status: string; deviceLabel: string | null; appVersion: string | null; lastSeenAt: string | null; branchCode: string }[];
  staff: { id: string; displayName: string; role: string; active: boolean; email: string | null }[];
  taxProfiles: { id: string; legalName: string; tin: string | null; vatRegistered: boolean }[];
  events: { id: string; createdAt: string; type: string; fromStatus: string | null; toStatus: string | null; reason: string; actorEmail: string | null; data: Record<string, unknown> }[];
  payments: { id: string; paidOn: string; amountMinor: number; currencyCode: string; method: string; reference: string | null; vendorInvoiceNo: string | null; invoiceId: string | null; periodStart: string; periodEnd: string }[];
  invoices: SubscriptionInvoiceSummary[];
}

const EVENT_TEXT: Record<string, string> = {
  STARTED: 'Subscription started',
  PLAN_CHANGED: 'Plan changed',
  STATUS_CHANGED: 'Status changed',
  PAYMENT_RECORDED: 'Payment recorded',
  REMINDER_SENT: 'Reminder emailed',
  INVOICE_ISSUED: 'Invoice issued',
  INVOICE_VOIDED: 'Invoice voided',
};

/**
 * Platform > one restaurant: its plan and dates, setup (branches, tills, managers,
 * tax details), invoices, payments and full log. SUPER admins can suspend, reactivate,
 * cancel, issue invoices, change plan and record a payment. Sales and tax documents are not shown here.
 */
export const PlatformTenantPage = () => {
  const { id = '' } = useParams();
  const me = usePlatformMe();
  const isSuper = me?.role === PlatformRole.SUPER;
  const [d, setD] = useState<Detail | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [reason, setReason] = useState('');
  const [planForm, setPlanForm] = useState({ planCode: '', billingPeriod: BillingPeriod.MONTHLY as BillingPeriod, reason: '' });
  const [pay, setPay] = useState({ amount: '', paidOn: new Date().toISOString().slice(0, 10), method: SubscriptionPaymentMethod.BANK_TRANSFER as string, periods: '1', reference: '', vendorInvoiceNo: '', invoiceId: '' });
  // Lazy initialiser: the default due date (a week from today) is read once, not on every render.
  const [invForm, setInvForm] = useState(() => ({ periods: '1', amount: '', dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), vendorInvoiceNo: '', note: '' }));
  const [selectedInvoice, setSelectedInvoice] = useState<SubscriptionInvoiceSummary | null>(null);

  useEffect(() => {
    let live = true;
    dfApi<Detail>('get', `/platform/tenants/${encodeURIComponent(id)}`)
      .then((r) => {
        if (!live) return;
        setD(r);
        setPlanForm((f) => ({ ...f, planCode: f.planCode || r.subscription?.plan.code || '', billingPeriod: r.subscription?.billingPeriod ?? f.billingPeriod }));
      })
      .catch((e: unknown) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [id, tick]);

  useEffect(() => {
    dfApi<Plan[]>('get', '/platform/plans').then(setPlans).catch(() => undefined);
  }, []);

  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      setError(null);
      setNotice(done);
      setTick((t) => t + 1);
    } catch (e) {
      setNotice(null);
      setError(errorText(e));
    }
  };

  const action = (kind: 'suspend' | 'reactivate' | 'cancel', done: string) =>
    run(async () => {
      if (kind !== 'reactivate' && !window.confirm(`${kind === 'suspend' ? 'Suspend' : 'Cancel'} ${d?.tenant.name}? The owner is emailed.`)) return;
      await dfApi('post', `/platform/tenants/${id}/${kind}`, null, { reason: reason.trim() });
      setReason('');
    }, done);

  if (!d) {
    return <main className="container menu-page">{error ? <div className="menu-error">{error}</div> : <p>Loading...</p>}</main>;
  }

  const sub = d.subscription;
  const blocked = sub?.status === 'SUSPENDED' || sub?.status === 'CANCELLED';
  const unitPrice = sub ? (sub.billingPeriod === BillingPeriod.YEARLY ? sub.plan.yearlyPriceMinor : sub.plan.monthlyPriceMinor) : 0;
  const expected = unitPrice * (Number(pay.periods) || 0);
  const amountMinor = toMinor(pay.amount);

  return (
    <main className="container menu-page">
      <Link to="/platform" className="ui-link">
        <ArrowLeft size={15} /> All restaurants
      </Link>
      <PageHeader eyebrow="Balasuriya Group · Restaurant" title={d.tenant.name} description={d.tenant.slug} actions={<StatusBadge status={sub?.status ?? null} />} />
      {error && (
        <div className="menu-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="ui-alert ui-alert-success" role="status">
          {notice}
        </div>
      )}

      <div className="card">
        <h3>Overview</h3>
        <table className="menu-table">
          <tbody>
            <tr>
              <th>Plan</th>
              <td>
                {sub ? `${sub.plan.name}, ${sub.billingPeriod === 'YEARLY' ? 'yearly' : 'monthly'} (${money(unitPrice, sub.plan.currencyCode)})` : 'No plan'}
              </td>
            </tr>
            <tr>
              <th>Trial ends</th>
              <td>{day(sub?.trialEndsAt)}</td>
            </tr>
            <tr>
              <th>Paid up to</th>
              <td>{day(sub?.currentPeriodEnd)}</td>
            </tr>
            {sub?.graceEndsAt && (
              <tr>
                <th>Grace ends</th>
                <td>{day(sub.graceEndsAt)}</td>
              </tr>
            )}
            <tr>
              <th>Using</th>
              <td>
                {d.usage.branches} of {limit(sub?.plan.maxBranches ?? null)} branches, {d.usage.terminals} of {limit(sub?.plan.maxTerminals ?? null)} tills
              </td>
            </tr>
            <tr>
              <th>Customer since</th>
              <td>{day(d.tenant.createdAt)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {isSuper && sub && (
        <div className="card">
          <h3>Suspend, reactivate or cancel</h3>
          <p>
            Suspending blocks the back office and stops tills uploading. Tills keep selling and saving offline, and upload everything
            when you reactivate. No data is ever deleted.
          </p>
          <div className="menu-toolbar">
            <label>
              Reason (kept in the log)
              <input value={reason} maxLength={400} placeholder="e.g. Asked to pause until January" onChange={(e) => setReason(e.target.value)} />
            </label>
            {blocked ? (
              <button type="button" className="btn btn-success" disabled={reason.trim().length < 3} onClick={() => void action('reactivate', 'Reactivated. The tills will upload what they saved.')}>
                Reactivate
              </button>
            ) : (
              <button type="button" className="btn btn-danger" disabled={reason.trim().length < 3} onClick={() => void action('suspend', 'Suspended.')}>
                Suspend
              </button>
            )}
            {sub.status !== 'CANCELLED' && (
              <button type="button" className="btn btn-outline" disabled={reason.trim().length < 3} onClick={() => void action('cancel', 'Cancelled. Data is kept.')}>
                Cancel subscription
              </button>
            )}
          </div>
        </div>
      )}

      {isSuper && (
        <div className="card">
          <h3>Issue subscription invoice</h3>
          <p>
            Sends an invoice to the restaurant owner (emailed and visible on their Billing page). Recording a payment settles it or issues a
            paid receipt automatically.
          </p>
          <div className="menu-toolbar">
            <label>
              {sub?.billingPeriod === 'YEARLY' ? 'Years' : 'Months'}
              <input type="number" min={1} max={24} value={invForm.periods} onChange={(e) => setInvForm({ ...invForm, periods: e.target.value })} />
            </label>
            <label>
              Amount (LKR, optional)
              <input value={invForm.amount} placeholder={unitPrice ? ((unitPrice * (Number(invForm.periods) || 1)) / 100).toFixed(2) : '12900.00'} onChange={(e) => setInvForm({ ...invForm, amount: e.target.value })} />
            </label>
            <label>
              Due date
              <input type="date" value={invForm.dueDate} onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })} />
            </label>
            <label>
              Our accounting ref (optional)
              <input value={invForm.vendorInvoiceNo} maxLength={60} onChange={(e) => setInvForm({ ...invForm, vendorInvoiceNo: e.target.value })} />
            </label>
            <label>
              Note (optional)
              <input value={invForm.note} maxLength={400} onChange={(e) => setInvForm({ ...invForm, note: e.target.value })} />
            </label>
            <button
              type="button"
              className="btn btn-outline"
              disabled={!sub}
              onClick={() =>
                void run(async () => {
                  const customMinor = invForm.amount.trim() ? toMinor(invForm.amount) : null;
                  await dfApi('post', `/platform/tenants/${id}/invoices`, null, {
                    periods: Number(invForm.periods),
                    dueDate: invForm.dueDate,
                    ...(customMinor ? { amountMinor: customMinor } : {}),
                    vendorInvoiceNo: invForm.vendorInvoiceNo.trim() || undefined,
                    note: invForm.note.trim() || undefined,
                  });
                  setInvForm((f) => ({ ...f, amount: '', vendorInvoiceNo: '', note: '' }));
                }, 'Invoice issued and emailed to the owner.')
              }
            >
              Issue invoice
            </button>
          </div>
        </div>
      )}

      {isSuper && (
        <div className="card">
          <h3>Record a payment</h3>
          <p>
            For a bank transfer, cheque or cash payment to Balasuriya Group. Settle an open invoice or record a direct payment; a paid
            receipt is generated and emailed to the owner.
          </p>
          <div className="menu-toolbar">
            {d.invoices.some((i) => i.status === 'OPEN') && (
              <label>
                Open invoice (optional)
                <select
                  value={pay.invoiceId}
                  onChange={(e) => {
                    const invId = e.target.value;
                    const inv = d.invoices.find((x) => x.id === invId);
                    setPay((p) => ({
                      ...p,
                      invoiceId: invId,
                      ...(inv
                        ? {
                            amount: (inv.amountMinor / 100).toFixed(2),
                            periods: String(inv.periods),
                            vendorInvoiceNo: inv.vendorInvoiceNo ?? p.vendorInvoiceNo,
                          }
                        : {}),
                    }));
                  }}
                >
                  <option value="">None (create paid receipt)</option>
                  {d.invoices
                    .filter((i) => i.status === 'OPEN')
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNo} ({money(i.amountMinor, i.currencyCode)})
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              Amount (LKR)
              <input value={pay.amount} placeholder={expected ? (expected / 100).toFixed(2) : '12900.00'} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
            </label>
            <label>
              {sub?.billingPeriod === 'YEARLY' ? 'Years' : 'Months'} paid
              <input type="number" min={1} max={24} value={pay.periods} onChange={(e) => setPay({ ...pay, periods: e.target.value })} />
            </label>
            <label>
              Paid on
              <input type="date" value={pay.paidOn} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} />
            </label>
            <label>
              Method
              <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                <option value="BANK_TRANSFER">Bank transfer</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CASH">Cash</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <label>
              Bank ref / cheque no.
              <input value={pay.reference} maxLength={100} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
            </label>
            <label>
              Our invoice no.
              <input value={pay.vendorInvoiceNo} maxLength={60} onChange={(e) => setPay({ ...pay, vendorInvoiceNo: e.target.value })} />
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!amountMinor || !sub}
              onClick={() =>
                void run(async () => {
                  await dfApi('post', `/platform/tenants/${id}/payments`, null, {
                    amountMinor,
                    paidOn: pay.paidOn,
                    method: pay.method,
                    periods: Number(pay.periods),
                    reference: pay.reference.trim() || undefined,
                    vendorInvoiceNo: pay.vendorInvoiceNo.trim() || undefined,
                    invoiceId: pay.invoiceId || undefined,
                  });
                  setPay({ ...pay, amount: '', reference: '', vendorInvoiceNo: '', invoiceId: '' });
                }, 'Payment recorded and the paid period extended.')
              }
            >
              Record payment
            </button>
          </div>
          {expected > 0 && amountMinor !== null && amountMinor !== expected && (
            <p className="muted">The plan price for this is {money(expected)}. A different amount is still recorded as typed.</p>
          )}
        </div>
      )}

      {isSuper && (
        <div className="card">
          <h3>Change plan</h3>
          <p>A smaller plan never stops branches or tills already in use; it only blocks adding more.</p>
          <div className="menu-toolbar">
            <label>
              Plan
              <select value={planForm.planCode} onChange={(e) => setPlanForm({ ...planForm, planCode: e.target.value })}>
                {plans
                  .filter((p) => p.active)
                  .map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name} ({limit(p.maxBranches)} branches, {limit(p.maxTerminals)} tills)
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Billing
              <select value={planForm.billingPeriod} onChange={(e) => setPlanForm({ ...planForm, billingPeriod: e.target.value as BillingPeriod })}>
                <option value="MONTHLY">Monthly</option>
                <option value="YEARLY">Yearly</option>
              </select>
            </label>
            <label>
              Reason
              <input value={planForm.reason} maxLength={400} onChange={(e) => setPlanForm({ ...planForm, reason: e.target.value })} />
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!planForm.planCode || planForm.reason.trim().length < 3}
              onClick={() =>
                void run(async () => {
                  await dfApi('post', `/platform/tenants/${id}/plan`, null, { ...planForm, reason: planForm.reason.trim() });
                  setPlanForm({ ...planForm, reason: '' });
                }, 'Plan changed.')
              }
            >
              Change plan
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <h3>Setup</h3>
        <table className="menu-table">
          <thead>
            <tr>
              <th>Branch</th>
              <th>Name</th>
              <th>Address</th>
              <th>In use</th>
            </tr>
          </thead>
          <tbody>
            {d.branches.map((b) => (
              <tr key={b.id}>
                <td>{b.code}</td>
                <td>{b.name}</td>
                <td>{b.address}</td>
                <td>{b.active ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="menu-table">
          <thead>
            <tr>
              <th>Till</th>
              <th>Name</th>
              <th>Status</th>
              <th>Computer</th>
              <th>Version</th>
              <th>Last seen</th>
            </tr>
          </thead>
          <tbody>
            {d.tills.map((t) => (
              <tr key={t.id}>
                <td>
                  {t.branchCode} / {t.code}
                </td>
                <td>{t.name}</td>
                <td>{t.status}</td>
                <td>{t.deviceLabel ?? ''}</td>
                <td>{t.appVersion ? `v${t.appVersion}` : ''}</td>
                <td>{dayTime(t.lastSeenAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="menu-table">
          <thead>
            <tr>
              <th>Manager</th>
              <th>Role</th>
              <th>Email</th>
            </tr>
          </thead>
          <tbody>
            {d.staff.map((s) => (
              <tr key={s.id}>
                <td>{s.displayName}</td>
                <td>{s.role}</td>
                <td>{s.email ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.taxProfiles.map((p) => (
          <p key={p.id}>
            Legal entity: {p.legalName}, TIN {p.tin ?? 'not given'}, {p.vatRegistered ? 'VAT registered' : 'not VAT registered'}
          </p>
        ))}
      </div>

      {selectedInvoice && (
        <SubscriptionInvoiceModal
          invoice={selectedInvoice}
          tenantName={d.tenant.name}
          planName={sub?.plan.name}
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
            {d.invoices.map((inv) => (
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
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-outline" onClick={() => setSelectedInvoice(inv)}>
                      View / Print
                    </button>
                    {isSuper && inv.status === 'OPEN' && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => {
                          const r = window.prompt(`Void invoice ${inv.invoiceNo}? Reason:`);
                          if (!r || r.trim().length < 3) return;
                          void run(() => dfApi('post', `/platform/tenants/${id}/invoices/${inv.id}/void`, null, { reason: r.trim() }), 'Invoice voided.');
                        }}
                      >
                        Void
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {d.invoices.length === 0 && (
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
              <th>Method</th>
              <th>Reference</th>
              <th>Our invoice</th>
              <th>Covers</th>
            </tr>
          </thead>
          <tbody>
            {d.payments.map((p) => (
              <tr key={p.id}>
                <td>{p.paidOn}</td>
                <td>{money(p.amountMinor, p.currencyCode)}</td>
                <td>{p.method}</td>
                <td>{p.reference ?? ''}</td>
                <td>{p.vendorInvoiceNo ?? ''}</td>
                <td>
                  {day(p.periodStart)} to {day(p.periodEnd)}
                </td>
              </tr>
            ))}
            {d.payments.length === 0 && (
              <tr>
                <td colSpan={6}>No payments yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Log</h3>
        <table className="menu-table">
          <thead>
            <tr>
              <th>When</th>
              <th>What</th>
              <th>Who</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {d.events.map((e) => (
              <tr key={e.id}>
                <td>{dayTime(e.createdAt)}</td>
                <td>
                  {EVENT_TEXT[e.type] ?? e.type}
                  {e.toStatus && e.type === 'STATUS_CHANGED' ? `: ${e.fromStatus ?? ''} to ${e.toStatus}` : ''}
                  {e.type === 'PLAN_CHANGED' ? `: ${String(e.data.fromPlan)} to ${String(e.data.toPlan)}` : ''}
                </td>
                <td>{e.actorEmail ?? 'Daily check'}</td>
                <td>{e.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TenantFeaturesPanel tenantId={id} canChange={isSuper} />
    </main>
  );
};

export default PlatformTenantPage;

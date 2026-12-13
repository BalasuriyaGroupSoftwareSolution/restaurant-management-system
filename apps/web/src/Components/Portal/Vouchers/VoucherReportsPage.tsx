import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FeatureKey } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { Badge, Bars, DetailList, EmptyState, ErrorBanner, Field, FieldRow, Loading, Notice, PageHeader, Panel, StatCard, StatGrid } from '../UI/ui';
import { day, errorText, money } from '../UI/format';
import { KIND_TEXT, STATUS_TONE, todayLocal } from './vouchers-api';
import './Vouchers.scss';

interface Report {
  period: { from: string; to: string; today: string; timeZone: string; branchId: string | null };
  gift: {
    openingOwedMinor: number;
    issuedCount: number;
    issuedMinor: number;
    redeemedMinor: number;
    reversedMinor: number;
    netRedeemedMinor: number;
    adjustedMinor: number;
    cancelledMinor: number;
    forfeitedMinor: number;
    convertedMinor: number;
    closingOwedMinor: number;
    outstandingMinor: number;
    outstandingCount: number;
    expiredHeldMinor: number;
  };
  discount: { uses: number; discountMinor: number };
  tillSales: { count: number; cashMinor: number; cardMinor: number; voided: number };
  uses: { count: number; offline: number; flagged: number; uncoveredMinor: number; absorbedMinor: number };
  campaigns: { id: string; name: string; kind: string; status: string; issued: number; issuedValueMinor: number; redeemedMinor: number; uses: number; outstandingMinor: number; discountMinor: number }[];
  corporate: { prepaidHeldMinor: number; prepaidUnappliedMinor: number; owedMinor: number; overdueMinor: number; unbilledMinor: number; outstandingVoucherValueMinor: number; prepaidReceivedMinor: number; statementPaymentsMinor: number; agreements: number } | null;
  byBranch: { branchId: string; name: string; uses: number; redeemedMinor: number; discountMinor: number }[] | null;
  byDay: { date: string; redeemedMinor: number; uses: number }[] | null;
  advanced: boolean;
}

/**
 * Voucher figures for owners and accountants. Gift voucher value is money
 * owed to customers until it is used; discounts reduce sales; corporate
 * prepaid money is held for the company. The page shows them apart and
 * leaves the booking and tax treatment to the restaurant's accountant.
 */
export const VoucherReportsPage = () => (
  <FeatureGate feature={FeatureKey.VOUCHER_BASIC} name="Vouchers">
    <ReportView />
  </FeatureGate>
);

function ReportView() {
  const { tenantId, currency, branches } = useTenantBranch();
  const today = todayLocal();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [branch, setBranch] = useState('');
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const m = (n: number) => money(n, currency);

  useEffect(() => {
    if (!tenantId || !from || !to) return;
    const q = new URLSearchParams({ from, to, ...(branch ? { branchId: branch } : {}) });
    dfApi<Report>('get', `/voucher-reports?${q.toString()}`, tenantId)
      .then((x) => {
        setR(x);
        setError(null);
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId, from, to, branch]);

  return (
    <div className="ui-page">
      <PageHeader eyebrow="Vouchers" title="Voucher reports" description="Gift voucher value, discounts and company money, kept apart because each is booked differently." />
      <Panel>
        <FieldRow>
          <Field label="From">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          {branches.length > 1 && (
            <Field label="Branch">
              <select aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)}>
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </FieldRow>
      </Panel>
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {!r ? (
        !error && <Loading />
      ) : (
        <>
          <Notice tone="info">
            These figures are kept apart so your accountant can book them. DineFlow does not decide the tax treatment of vouchers or prepaid money, and these reports are not approved tax documents.
          </Notice>

          <Panel title="Gift vouchers (money owed to customers)" description="Value of vouchers with money on them. Selling one is not a sale: the sale happens when the voucher is used.">
            <StatGrid>
              <StatCard label="Owed now" value={m(r.gift.outstandingMinor)} hint={`${r.gift.outstandingCount} vouchers can still be used`} />
              <StatCard label="Issued in period" value={m(r.gift.issuedMinor)} hint={`${r.gift.issuedCount} vouchers`} />
              <StatCard label="Used in period" value={m(r.gift.netRedeemedMinor)} hint={r.gift.reversedMinor ? `${m(r.gift.reversedMinor)} given back on refunds` : 'After refunds'} />
              <StatCard label="Expired, still held" value={m(r.gift.expiredHeldMinor)} hint="Value left on expired vouchers. Kept as owed until you decide." tone={r.gift.expiredHeldMinor ? 'warning' : undefined} />
            </StatGrid>
            {r.tillSales.count + r.tillSales.voided > 0 && (
              <p className="cust-sub">
                Sold on tills in the period: {r.tillSales.count} vouchers, {m(r.tillSales.cashMinor)} in cash and {m(r.tillSales.cardMinor)} by card
                {r.tillSales.voided ? ` (${r.tillSales.voided} sales taken back)` : ''}. This money is owed to customers until they use the vouchers.
              </p>
            )}
            <DetailList
              items={[
                { label: `Owed at the start (${day(r.period.from)})`, value: m(r.gift.openingOwedMinor) },
                { label: '+ Issued', value: m(r.gift.issuedMinor) },
                { label: '− Used on bills', value: m(r.gift.redeemedMinor) },
                { label: '+ Given back on refunds', value: m(r.gift.reversedMinor) },
                { label: '± Corrections', value: m(r.gift.adjustedMinor) },
                { label: '− Cancelled', value: m(r.gift.cancelledMinor) },
                { label: '− Lost (single-visit vouchers)', value: m(r.gift.forfeitedMinor) },
                { label: '− Turned into loyalty points', value: m(r.gift.convertedMinor) },
                { label: `Owed at the end (${day(r.period.to)})`, value: <strong>{m(r.gift.closingOwedMinor)}</strong> },
              ]}
            />
          </Panel>

          <StatGrid>
            <StatCard label="Discounts from discount vouchers" value={m(r.discount.discountMinor)} hint={`${r.discount.uses} bills. A reduction of sales, not a payment.`} />
            <StatCard label="Voucher uses" value={r.uses.count} hint={`${r.uses.offline} while a till was offline`} />
            <StatCard
              label="Uses needing a decision"
              value={r.uses.flagged}
              hint={r.uses.flagged ? <Link to="/vouchers/uses">{m(r.uses.uncoveredMinor)} not covered. Decide now</Link> : 'None'}
              tone={r.uses.flagged ? 'warning' : undefined}
            />
            <StatCard label="Absorbed by the restaurant" value={m(r.uses.absorbedMinor)} hint="Offline overspends you chose not to charge" />
          </StatGrid>

          {r.corporate && (
            <Panel title="Corporate" description={`${r.corporate.agreements} agreements, all branches.`}>
              <StatGrid>
                <StatCard label="Prepaid money held" value={m(r.corporate.prepaidHeldMinor)} hint="Paid in by companies, not used yet. Owed to them, not income." />
                <StatCard label="Owed by companies" value={m(r.corporate.owedMinor)} hint={r.corporate.overdueMinor ? `${m(r.corporate.overdueMinor)} overdue` : 'Nothing overdue'} tone={r.corporate.overdueMinor ? 'danger' : undefined} />
                <StatCard label="Used, not billed yet" value={m(r.corporate.unbilledMinor)} hint="Goes on the next statement" />
                <StatCard label="Company voucher value not used" value={m(r.corporate.outstandingVoucherValueMinor)} />
              </StatGrid>
              <DetailList
                items={[
                  { label: 'Prepaid money received in period', value: m(r.corporate.prepaidReceivedMinor) },
                  { label: 'Statement payments received in period', value: m(r.corporate.statementPaymentsMinor) },
                ]}
              />
            </Panel>
          )}

          <Panel title="By campaign" flush>
            {r.campaigns.length === 0 ? (
              <EmptyState title="No campaigns" />
            ) : (
              <table className="ui-table" data-testid="voucher-report-campaigns">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th className="num">Issued</th>
                    <th className="num">Value issued</th>
                    <th className="num">Uses</th>
                    <th className="num">Used / discount</th>
                    <th className="num">Still owed</th>
                  </tr>
                </thead>
                <tbody>
                  {r.campaigns.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link className="strong" to={`/vouchers/campaigns/${c.id}`}>
                          {c.name}
                        </Link>{' '}
                        <Badge tone={STATUS_TONE[c.status] ?? 'neutral'}>{c.status.toLowerCase()}</Badge>
                        <div className="cust-sub">{KIND_TEXT[c.kind as keyof typeof KIND_TEXT] ?? c.kind}</div>
                      </td>
                      <td className="num">{c.issued}</td>
                      <td className="num">{c.kind === 'STORED_VALUE' ? m(c.issuedValueMinor) : '—'}</td>
                      <td className="num">{c.uses}</td>
                      <td className="num">{c.kind === 'DISCOUNT' ? m(c.discountMinor) : m(c.redeemedMinor)}</td>
                      <td className="num">{c.kind === 'STORED_VALUE' ? m(c.outstandingMinor) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          {r.advanced ? (
            <>
              {r.byDay && (
                <Panel title="Voucher value used by day">
                  <Bars items={r.byDay.map((d) => ({ key: d.date, label: d.date.slice(5), value: d.redeemedMinor, valueText: d.uses ? String(d.uses) : undefined, title: `${day(d.date)}: ${m(d.redeemedMinor)}, ${d.uses} uses` }))} />
                </Panel>
              )}
              {r.byBranch && r.byBranch.length > 0 && (
                <Panel title="By branch" flush>
                  <table className="ui-table" data-testid="voucher-report-branches">
                    <thead>
                      <tr>
                        <th>Branch</th>
                        <th className="num">Uses</th>
                        <th className="num">Gift value used</th>
                        <th className="num">Discounts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.byBranch.map((b) => (
                        <tr key={b.branchId}>
                          <td>{b.name}</td>
                          <td className="num">{b.uses}</td>
                          <td className="num">{m(b.redeemedMinor)}</td>
                          <td className="num">{m(b.discountMinor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              )}
            </>
          ) : (
            <Notice tone="info">Day-by-day and branch figures come with voucher analytics in a higher plan or as an add-on (Modules page).</Notice>
          )}
        </>
      )}
    </div>
  );
}

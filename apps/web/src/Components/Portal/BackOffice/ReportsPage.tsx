import { useEffect, useState } from 'react';
import { formatMinor } from '@dineflow/tax-core';
import { Banknote, Receipt, ReceiptText, TrendingUp } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from './useTenantBranch';
import { Bars, ErrorBanner, Field, PageHeader, Panel, ShareBar, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { CHANNEL_TEXT, dayKey, type SalesReport } from './reports.types';
import './BackOffice.scss';

type Scope = 'branch' | 'all';
type Range = 'today' | 'week' | 'month' | 'custom';

const monthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA');
};

/**
 * Stage 11: sales reports from the orders tills uploaded. Management figures
 * for the owner; not a VAT return (VAT documents are on the Tax invoices page).
 */
export const ReportsPage = () => {
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));
  const { tenantId, branches, branchId, currency } = useTenantBranch();
  const [scope, setScope] = useState<Scope>('branch');
  const [range, setRange] = useState<Range>('today');
  const [from, setFrom] = useState(() => dayKey());
  const [to, setTo] = useState(() => dayKey());
  const [report, setReport] = useState<SalesReport | null>(null);

  const pickRange = (r: Range) => {
    setRange(r);
    if (r === 'today') {
      setFrom(dayKey());
      setTo(dayKey());
    } else if (r === 'week') {
      setFrom(dayKey(6));
      setTo(dayKey());
    } else if (r === 'month') {
      setFrom(monthStart());
      setTo(dayKey());
    }
  };

  const reportBranch = scope === 'all' ? '' : branchId;
  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    dfApi<SalesReport>('get', `/reports/sales?from=${from}&to=${to}${reportBranch ? `&branchId=${reportBranch}` : ''}`, tenantId)
      .then((r) => {
        if (!live) return;
        setReport(r);
        setError(null);
      })
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, reportBranch, from, to]);

  const money = (minor: number) => `${currency} ${formatMinor(minor, 2)}`;
  const branchName = branches.find((b) => b.id === branchId)?.name ?? '';
  const paymentTotal = report ? report.byPayment.CASH + report.byPayment.CARD_TERMINAL + report.byPayment.CARD_INTEGRATED : 0;
  const maxItem = Math.max(1, ...(report?.topItems.map((i) => i.salesMinor) ?? []));

  return (
    <div className="ui-page">
      <PageHeader title="Sales reports" description="Management figures from till receipts by trading day. Not a VAT return: VAT documents are on Tax invoices." />
      <ErrorBanner error={error} onClose={() => setError(null)} />

      <Panel flush>
        <Toolbar>
          <Tabs<Range>
            items={[
              { id: 'today', label: 'Today' },
              { id: 'week', label: 'Last 7 days' },
              { id: 'month', label: 'This month' },
              { id: 'custom', label: 'Custom' },
            ]}
            value={range}
            onChange={pickRange}
          />
          {range === 'custom' && (
            <>
              <Field label="From">
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="To">
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </>
          )}
          <div className="ui-toolbar-right">
            <Tabs<Scope>
              items={[
                { id: 'branch', label: branchName || 'This branch' },
                { id: 'all', label: 'All branches' },
              ]}
              value={scope}
              onChange={setScope}
            />
          </div>
        </Toolbar>
      </Panel>

      {report && (
        <>
          {report.taxMismatches > 0 && (
            <div className="ui-alert ui-alert-error" role="alert">
              <span>{report.taxMismatches} orders have till totals that differ from the cloud&apos;s calculation. Check them on the Orders page.</span>
            </div>
          )}
          <StatGrid>
            <StatCard label="Sales" value={money(report.salesMinor)} hint={`Tax included ${money(report.taxMinor)}${report.serviceChargeMinor ? ` · service charge ${money(report.serviceChargeMinor)}` : ''}`} icon={TrendingUp} />
            <StatCard label="Paid orders" value={report.orders.paid} hint={`${report.orders.open} still open · ${report.orders.voided} voided`} icon={Receipt} tone="info" />
            <StatCard label="Average order" value={money(report.averageOrderMinor)} hint={`Discounts ${money(report.discountMinor)}`} icon={ReceiptText} tone="success" />
            <StatCard label="Refunds" value={money(report.refundsMinor)} hint={`${report.orders.refunded} orders`} icon={Banknote} tone="warning" />
          </StatGrid>

          <div className="ui-grid-2">
            <Panel title="Sales by day">
              <Bars items={report.byDay.map((d) => ({ key: d.date, label: d.date.slice(5), value: d.salesMinor, title: `${d.date}: ${money(d.salesMinor)}, ${d.orders} orders` }))} />
            </Panel>
            <Panel title="Busy hours">
              <Bars items={report.byHour.map((h) => ({ key: String(h.hour), label: `${String(h.hour).padStart(2, '0')}:00`, value: h.salesMinor, title: `${h.orders} orders, ${money(h.salesMinor)}` }))} />
            </Panel>

            <Panel title="Money taken" flush>
              <table className="ui-table">
                <tbody>
                  {(
                    [
                      ['Cash', report.byPayment.CASH],
                      ['Card (bank machine)', report.byPayment.CARD_TERMINAL],
                      ['Card (connected provider)', report.byPayment.CARD_INTEGRATED],
                    ] as const
                  ).map(([label, value]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td style={{ width: '40%' }}>
                        <ShareBar value={value} max={paymentTotal} />
                      </td>
                      <td className="num strong">{money(value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            <Panel title="Order types" flush>
              <table className="ui-table">
                <tbody>
                  {report.byChannel.map((c) => (
                    <tr key={c.channel}>
                      <td>{CHANNEL_TEXT[c.channel] ?? c.channel}</td>
                      <td className="num muted">{c.orders} orders</td>
                      <td className="num strong">{money(c.salesMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            <Panel title="Best sellers" flush>
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Sold</th>
                    <th />
                    <th className="num">Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {report.topItems.map((i) => (
                    <tr key={i.name}>
                      <td className="strong">{i.name}</td>
                      <td className="num">{i.quantity}</td>
                      <td style={{ width: '30%' }}>
                        <ShareBar value={i.salesMinor} max={maxItem} />
                      </td>
                      <td className="num">{money(i.salesMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            <Panel title="Kitchen" flush>
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Station</th>
                    <th className="num">Tickets</th>
                    <th className="num">Average time to ready</th>
                  </tr>
                </thead>
                <tbody>
                  {report.kitchen.map((k) => (
                    <tr key={k.station}>
                      <td className="strong">{k.station}</td>
                      <td className="num">{k.tickets}</td>
                      <td className="num">{k.averageMinutesToReady} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            <Panel title="Sales by day (table)" flush>
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th className="num">Orders</th>
                    <th className="num">Sales</th>
                    <th className="num">Of which tax</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byDay.map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td className="num">{d.orders}</td>
                      <td className="num">{money(d.salesMinor)}</td>
                      <td className="num muted">{money(d.taxMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
};

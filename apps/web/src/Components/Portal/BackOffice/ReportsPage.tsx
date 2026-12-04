import { useEffect, useState } from 'react';
import { formatMinor } from '@dineflow/tax-core';
import { Header } from '../../Common/Header/Header';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import { useTenantBranch } from './useTenantBranch';
import '../Menu/Menu.scss';

interface SalesReport {
  orders: { paid: number; refunded: number; voided: number; open: number };
  salesMinor: number;
  taxMinor: number;
  netMinor: number;
  discountMinor: number;
  refundsMinor: number;
  averageOrderMinor: number;
  taxMismatches: number;
  byDay: { date: string; orders: number; salesMinor: number; taxMinor: number }[];
  byChannel: { channel: string; orders: number; salesMinor: number }[];
  byHour: { hour: number; orders: number; salesMinor: number }[];
  byPayment: Record<'CASH' | 'CARD_TERMINAL' | 'CARD_INTEGRATED', number>;
  topItems: { name: string; quantity: number; salesMinor: number }[];
  kitchen: { station: string; tickets: number; averageMinutesToReady: number }[];
}

const today = () => new Date().toLocaleDateString('en-CA');
const ALL = '';

/**
 * Stage 11: sales reports from the orders tills uploaded. Management figures
 * for the owner; not a VAT return (VAT documents are on the Tax invoices page).
 */
export const ReportsPage = () => {
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));
  const { memberships, tenantId, setTenantId, branches, currency } = useTenantBranch(fail);
  const [branchId, setBranchId] = useState(ALL);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<SalesReport | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    dfApi<SalesReport>('get', `/reports/sales?from=${from}&to=${to}${branchId ? `&branchId=${branchId}` : ''}`, tenantId)
      .then((r) => {
        if (!live) return;
        setReport(r);
        setError(null);
      })
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, from, to]);

  const money = (minor: number) => `${currency} ${formatMinor(minor, 2)}`;
  const maxHour = Math.max(1, ...(report?.byHour.map((h) => h.salesMinor) ?? []));

  return (
    <div>
      <Header brandTitle="DineFlow" dashboardPath={`/${PORTAL_ROUTES.DASHBOARD}`} settingsPath={`/${PORTAL_ROUTES.SETTINGS}`} />
      <main className="container menu-page">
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
          <label>
            Branch
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value={ALL}>All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code}: {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>

        {error && (
          <div className="menu-error" role="alert">
            {error}
          </div>
        )}

        {report && (
          <>
            <div className="card">
              <h3>Sales</h3>
              <p>
                <strong>{money(report.salesMinor)}</strong> from <strong>{report.orders.paid}</strong> paid orders (average {money(report.averageOrderMinor)}).
                Tax included {money(report.taxMinor)}; discounts given {money(report.discountMinor)}.
              </p>
              <p>
                Refunded: {report.orders.refunded} orders, {money(report.refundsMinor)}. Voided: {report.orders.voided}. Still open: {report.orders.open}.
              </p>
              {report.taxMismatches > 0 && (
                <p className="menu-error" role="alert">
                  {report.taxMismatches} orders have till totals that differ from the cloud&apos;s calculation. Check them on the Orders page.
                </p>
              )}
              <p style={{ fontSize: '13px', color: '#64748b' }}>Management figures from till receipts by trading day. Not a VAT return.</p>
            </div>

            <div className="card">
              <h3>Money taken</h3>
              <table className="menu-table">
                <tbody>
                  <tr>
                    <td>Cash</td>
                    <td>{money(report.byPayment.CASH)}</td>
                  </tr>
                  <tr>
                    <td>Card (bank machine)</td>
                    <td>{money(report.byPayment.CARD_TERMINAL)}</td>
                  </tr>
                  <tr>
                    <td>Card (connected provider)</td>
                    <td>{money(report.byPayment.CARD_INTEGRATED)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="card">
              <h3>By day</h3>
              <table className="menu-table">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Orders</th>
                    <th>Sales</th>
                    <th>Of which tax</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byDay.map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>{d.orders}</td>
                      <td>{money(d.salesMinor)}</td>
                      <td>{money(d.taxMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card">
              <h3>Busy hours</h3>
              <table className="menu-table">
                <tbody>
                  {report.byHour.map((h) => (
                    <tr key={h.hour}>
                      <td>{String(h.hour).padStart(2, '0')}:00</td>
                      <td style={{ width: '60%' }}>
                        <div style={{ background: '#0f766e', height: '12px', width: `${(h.salesMinor / maxHour) * 100}%` }} />
                      </td>
                      <td>{h.orders} orders</td>
                      <td>{money(h.salesMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card">
              <h3>Best sellers</h3>
              <table className="menu-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Sold</th>
                    <th>Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {report.topItems.map((i) => (
                    <tr key={i.name}>
                      <td>{i.name}</td>
                      <td>{i.quantity}</td>
                      <td>{money(i.salesMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="card">
              <h3>Order type and kitchen</h3>
              <table className="menu-table">
                <tbody>
                  {report.byChannel.map((c) => (
                    <tr key={c.channel}>
                      <td>{c.channel.replace('_', ' ').toLowerCase()}</td>
                      <td>{c.orders} orders</td>
                      <td>{money(c.salesMinor)}</td>
                    </tr>
                  ))}
                  {report.kitchen.map((k) => (
                    <tr key={k.station}>
                      <td>Kitchen {k.station}</td>
                      <td>{k.tickets} tickets</td>
                      <td>{k.averageMinutesToReady} min to ready on average</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
};

import { useEffect, useState } from 'react';
import { formatMinor } from '@dineflow/tax-core';
import { Header } from '../../Common/Header/Header';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import type { Branch, Membership } from '../Menu/menu.types';
import '../Menu/Menu.scss';

const TENANT_KEY = 'dineflow.tenantId';

interface CloudOrder {
  id: string;
  receiptNo: string;
  status: string;
  channel: string;
  tableLabel: string | null;
  customerName: string | null;
  totalMinor: number;
  taxMinor: number;
  lineCount: number;
  openedAt: string;
  version: number;
  taxCheck: 'OK' | 'MISMATCH' | 'NOT_CHECKED';
  updatedAt: string;
}

interface CloudShift {
  id: string;
  status: string;
  openedAt: string;
  closedAt: string | null;
  openingFloatMinor: number;
  expectedCashMinor: number | null;
  countedCashMinor: number | null;
  varianceMinor: number | null;
  totals: { orders: number; salesMinor: number; byMethod: Record<string, number> };
}

const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the browser's time zone

/**
 * Stage 7 dashboard screen: the orders tills have uploaded for one branch and
 * day. A till offline for a while uploads its orders when it reconnects, so
 * this list can grow later for a past day.
 */
export const OrdersPage = () => {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(() => localStorage.getItem(TENANT_KEY));
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState(today);
  const [orders, setOrders] = useState<CloudOrder[]>([]);
  const [shifts, setShifts] = useState<CloudShift[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    dfApi<Membership[]>('get', '/tenants/mine')
      .then((mine) => {
        if (!live) return;
        setMemberships(mine);
        setTenantId((current) => (current && mine.some((m) => m.tenant.id === current) ? current : (mine[0]?.tenant.id ?? null)));
      })
      .catch((e: unknown) => live && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    localStorage.setItem(TENANT_KEY, tenantId);
    let live = true;
    dfApi<Branch[]>('get', '/branches', tenantId)
      .then((b) => {
        if (!live) return;
        setBranches(b);
        setBranchId((current) => (current && b.some((x) => x.id === current) ? current : (b[0]?.id ?? '')));
      })
      .catch((e: unknown) => live && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    Promise.all([
      dfApi<CloudOrder[]>('get', `/branches/${branchId}/orders?date=${date}`, tenantId),
      dfApi<CloudShift[]>('get', `/branches/${branchId}/shifts?date=${date}`, tenantId),
    ])
      .then(([rows, shiftRows]) => {
        if (!live) return;
        setOrders(rows);
        setShifts(shiftRows);
        setError(null);
      })
      .catch((e: unknown) => live && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, date, tick]);

  // Refresh every 15 seconds so orders appear as tills upload them.
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 15_000);
    return () => clearInterval(timer);
  }, []);

  const currency = memberships.find((m) => m.tenant.id === tenantId)?.tenant.currencyCode ?? '';
  const money = (minor: number) => `${currency} ${formatMinor(minor, 2)}`;
  const live = orders.filter((o) => o.status === 'PAID');
  const flagged = orders.filter((o) => o.taxCheck === 'MISMATCH');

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
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code}: {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trading day
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        {error && (
          <div className="menu-error" role="alert">
            {error}
          </div>
        )}

        <div className="card">
          <p>
            <strong>{live.length}</strong> paid orders, total <strong>{money(live.reduce((n, o) => n + o.totalMinor, 0))}</strong> (includes tax{' '}
            {money(live.reduce((n, o) => n + o.taxMinor, 0))}). These are till receipts, not VAT tax invoices.
          </p>
          {flagged.length > 0 && (
            <p className="menu-error" role="alert">
              {flagged.length} orders have totals that differ from the cloud&apos;s own tax calculation. Check them before any tax invoice is issued.
            </p>
          )}
          <table className="menu-table">
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Time</th>
                <th>Type</th>
                <th>Table / customer</th>
                <th>Items</th>
                <th>Status</th>
                <th>Total</th>
                <th>Tax check</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>{o.receiptNo}</td>
                  <td>{new Date(o.openedAt).toLocaleTimeString()}</td>
                  <td>{o.channel.replace('_', ' ').toLowerCase()}</td>
                  <td>{o.tableLabel ?? o.customerName ?? ''}</td>
                  <td>{o.lineCount}</td>
                  <td>{o.status.replaceAll('_', ' ').toLowerCase()}</td>
                  <td>{money(o.totalMinor)}</td>
                  <td>{o.taxCheck === 'OK' ? 'OK' : o.taxCheck === 'MISMATCH' ? 'Differs' : 'Not checked'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {orders.length === 0 && <p>No orders uploaded for this day yet.</p>}
        </div>

        <div className="card">
          <h3>Till shifts</h3>
          <table className="menu-table">
            <thead>
              <tr>
                <th>Opened</th>
                <th>Closed</th>
                <th>Orders</th>
                <th>Sales</th>
                <th>Cash</th>
                <th>Card</th>
                <th>Float</th>
                <th>Cash expected</th>
                <th>Counted</th>
                <th>Difference</th>
              </tr>
            </thead>
            <tbody>
              {shifts.map((s) => (
                <tr key={s.id}>
                  <td>{new Date(s.openedAt).toLocaleTimeString()}</td>
                  <td>{s.closedAt ? new Date(s.closedAt).toLocaleTimeString() : 'Open'}</td>
                  <td>{s.totals.orders}</td>
                  <td>{money(s.totals.salesMinor)}</td>
                  <td>{money(s.totals.byMethod.CASH ?? 0)}</td>
                  <td>{money((s.totals.byMethod.CARD_TERMINAL ?? 0) + (s.totals.byMethod.CARD_INTEGRATED ?? 0))}</td>
                  <td>{money(s.openingFloatMinor)}</td>
                  <td>{s.expectedCashMinor === null ? '' : money(s.expectedCashMinor)}</td>
                  <td>{s.countedCashMinor === null ? '' : money(s.countedCashMinor)}</td>
                  <td>{s.varianceMinor === null ? '' : money(s.varianceMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shifts.length === 0 && <p>No shifts uploaded for this day yet.</p>}
        </div>
      </main>
    </div>
  );
};

import { useEffect, useState } from 'react';
import { formatMinor } from '@dineflow/tax-core';
import { AlertTriangle, CircleDot, Receipt, Search, TrendingUp } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { clock } from '../UI/format';
import { CHANNEL_TEXT, dayKey } from '../BackOffice/reports.types';
import { ORDER_TONE, statusText, type CloudOrder, type CloudShift } from './orders.types';

type Filter = 'all' | 'open' | 'paid' | 'other';
const FILTER: Record<Filter, (o: CloudOrder) => boolean> = {
  all: () => true,
  open: (o) => o.status === 'OPEN' || o.status === 'SENT',
  paid: (o) => o.status === 'PAID',
  other: (o) => !['OPEN', 'SENT', 'PAID'].includes(o.status),
};

/**
 * Stage 7 dashboard screen: the orders tills have uploaded for one branch and
 * day. A till offline for a while uploads its orders when it reconnects, so
 * this list can grow later for a past day.
 */
export const OrdersPage = () => {
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(String(e instanceof Error ? e.message : e));
  const { tenantId, branchId, currency } = useTenantBranch();
  const [date, setDate] = useState(() => dayKey());
  const [orders, setOrders] = useState<CloudOrder[]>([]);
  const [shifts, setShifts] = useState<CloudShift[]>([]);
  const [tick, setTick] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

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
      .catch((e: unknown) => live && fail(e));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, date, tick]);

  // Refresh every 15 seconds so orders appear as tills upload them.
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 15_000);
    return () => clearInterval(timer);
  }, []);

  const money = (minor: number) => `${currency} ${formatMinor(minor, 2)}`;
  const paid = orders.filter(FILTER.paid);
  const open = orders.filter(FILTER.open);
  const flagged = orders.filter((o) => o.taxCheck === 'MISMATCH');
  const q = search.trim().toLowerCase();
  const shown = orders.filter(FILTER[filter]).filter((o) => !q || [o.receiptNo, o.tableLabel, o.customerName].some((v) => v?.toLowerCase().includes(q)));
  const isToday = date === dayKey();

  return (
    <div className="ui-page">
      <PageHeader
        title="Orders"
        description="Orders the tills have uploaded. These are till receipts, not VAT tax invoices. Updates every 15 seconds."
        actions={
          <>
            {!isToday && (
              <button type="button" className="btn btn-outline" onClick={() => setDate(dayKey())}>
                Today
              </button>
            )}
            <input type="date" aria-label="Trading day" value={date} onChange={(e) => setDate(e.target.value)} />
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {flagged.length > 0 && (
        <div className="ui-alert ui-alert-error" role="alert">
          <AlertTriangle size={18} />
          <span>{flagged.length} orders have totals that differ from the cloud&apos;s own tax calculation. Check them before any tax invoice is issued.</span>
        </div>
      )}

      <StatGrid>
        <StatCard label="Sales" value={money(paid.reduce((n, o) => n + o.totalMinor, 0))} hint={`Includes tax ${money(paid.reduce((n, o) => n + o.taxMinor, 0))}`} icon={TrendingUp} />
        <StatCard label="Paid orders" value={paid.length} icon={Receipt} tone="success" />
        <StatCard label="Open orders" value={open.length} hint="Not paid yet" icon={CircleDot} tone="info" />
        <StatCard label="Tax check differs" value={flagged.length} icon={AlertTriangle} tone={flagged.length > 0 ? 'danger' : 'neutral'} />
      </StatGrid>

      <Panel flush>
        <Toolbar>
          <Tabs<Filter>
            items={[
              { id: 'all', label: 'All', count: orders.length },
              { id: 'open', label: 'Open', count: open.length },
              { id: 'paid', label: 'Paid', count: paid.length },
              { id: 'other', label: 'Voided & refunded', count: orders.filter(FILTER.other).length },
            ]}
            value={filter}
            onChange={setFilter}
          />
          <div className="ui-toolbar-right ui-search">
            <Search size={16} />
            <input aria-label="Search orders" placeholder="Receipt, table or customer" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </Toolbar>
        <table className="ui-table">
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Time</th>
              <th>Type</th>
              <th>Table / customer</th>
              <th className="num">Items</th>
              <th>Status</th>
              <th className="num">Total</th>
              <th>Checks</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((o) => (
              <tr key={o.id}>
                <td className="strong">{o.receiptNo}</td>
                <td>{clock(o.openedAt)}</td>
                <td>{CHANNEL_TEXT[o.channel] ?? o.channel}</td>
                <td>{o.tableLabel ?? o.customerName ?? ''}</td>
                <td className="num">{o.lineCount}</td>
                <td>
                  <Badge tone={ORDER_TONE[o.status] ?? 'neutral'}>{statusText(o.status)}</Badge>
                </td>
                <td className="num strong">{money(o.totalMinor)}</td>
                <td>
                  {o.taxCheck === 'OK' ? (
                    <Badge tone="success">OK</Badge>
                  ) : o.taxCheck === 'MISMATCH' ? (
                    <Badge tone="danger">Differs</Badge>
                  ) : (
                    <Badge>Not checked</Badge>
                  )}
                  {o.promoCheck === 'MISMATCH' && (
                    <div>
                      <Badge tone="warning">Promotion differs</Badge>
                    </div>
                  )}
                  {o.promoCheck === 'NOT_CHECKED' && (
                    <div>
                      <Badge tone="warning">Promotion not checked</Badge>
                    </div>
                  )}
                  {!!o.promoDiscountMinor && <div className="muted small">Promotions −{money(o.promoDiscountMinor)}</div>}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={8} className="ui-table-empty">
                  <EmptyState
                    icon={Receipt}
                    title={orders.length === 0 ? 'No orders uploaded for this day yet' : 'No orders match'}
                    text={orders.length === 0 ? 'Orders appear here when the tills upload them.' : 'Try another tab or search.'}
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>

      <Panel title="Till shifts" description="Cash drawer sessions for this day." flush>
        <table className="ui-table">
          <thead>
            <tr>
              <th>Opened</th>
              <th>Closed</th>
              <th className="num">Orders</th>
              <th className="num">Sales</th>
              <th className="num">Cash</th>
              <th className="num">Card</th>
              <th className="num">Float</th>
              <th className="num">Cash expected</th>
              <th className="num">Counted</th>
              <th className="num">Difference</th>
            </tr>
          </thead>
          <tbody>
            {shifts.map((s) => (
              <tr key={s.id}>
                <td>{clock(s.openedAt)}</td>
                <td>{s.closedAt ? clock(s.closedAt) : <Badge tone="info">Open</Badge>}</td>
                <td className="num">{s.totals.orders}</td>
                <td className="num strong">{money(s.totals.salesMinor)}</td>
                <td className="num">{money(s.totals.byMethod.CASH ?? 0)}</td>
                <td className="num">{money((s.totals.byMethod.CARD_TERMINAL ?? 0) + (s.totals.byMethod.CARD_INTEGRATED ?? 0))}</td>
                <td className="num">{money(s.openingFloatMinor)}</td>
                <td className="num">{s.expectedCashMinor === null ? '' : money(s.expectedCashMinor)}</td>
                <td className="num">{s.countedCashMinor === null ? '' : money(s.countedCashMinor)}</td>
                <td className="num">
                  {s.varianceMinor === null ? '' : s.varianceMinor === 0 ? <Badge tone="success">Exact</Badge> : <Badge tone={s.varianceMinor < 0 ? 'danger' : 'warning'}>{money(s.varianceMinor)}</Badge>}
                </td>
              </tr>
            ))}
            {shifts.length === 0 && (
              <tr>
                <td colSpan={10} className="ui-table-empty">
                  <EmptyState title="No shifts uploaded for this day yet" />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>
    </div>
  );
};

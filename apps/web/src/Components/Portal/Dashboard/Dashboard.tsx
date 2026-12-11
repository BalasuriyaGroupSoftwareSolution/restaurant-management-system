import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatMinor } from '@dineflow/tax-core';
import type { TenantBilling } from '@dineflow/shared-types';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  ChefHat,
  CircleDot,
  CreditCard,
  FileText,
  Monitor,
  Receipt,
  ReceiptText,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../../Context/useAuth';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import { useWorkspace } from '../Workspace/workspace-context';
import { Badge, Bars, EmptyState, ErrorBanner, PageHeader, Panel, ShareBar, StatCard, StatGrid, Tabs, type Tone } from '../UI/ui';
import { ago, clock, day, percentChange } from '../UI/format';
import { CHANNEL_TEXT, dayKey, type SalesReport } from '../BackOffice/reports.types';
import { ORDER_TONE, statusText, type CloudOrder } from '../Orders/orders.types';
import './Dashboard.scss';

interface Till {
  id: string;
  name: string;
  code: string;
  status: 'UNPAIRED' | 'ACTIVE' | 'DISABLED' | 'LOST';
  appVersion?: string | null;
  lastSeenAt: string | null;
}
interface StockLevel {
  stockItemId: string;
  name: string;
  low: boolean;
}
interface InvoiceRequest {
  id: string;
  level: 'OK' | 'WARN' | 'ESCALATE' | 'OVERDUE';
}
interface FilingSummary {
  pending: number;
  dueForManualFiling: number;
  rejected: number;
  openExceptions: number;
}

/** The periods you can pick; each is compared with the same number of days just before it. */
type Range = 'today' | 'yesterday' | 'week' | 'month';
const RANGES: Record<Range, { label: string; from: number; to: number; versus: string }> = {
  today: { label: 'Today', from: 0, to: 0, versus: 'vs yesterday' },
  yesterday: { label: 'Yesterday', from: 1, to: 1, versus: 'vs the day before' },
  week: { label: 'Last 7 days', from: 6, to: 0, versus: 'vs the 7 days before' },
  month: { label: 'Last 30 days', from: 29, to: 0, versus: 'vs the 30 days before' },
};

const ONLINE_MS = 10 * 60_000;
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

interface Alert {
  tone: Tone;
  icon: LucideIcon;
  text: string;
  to: string;
}

/**
 * The back-office home page: sales for the chosen period against the period
 * before, today's orders and tills, and anything that needs attention. Every
 * figure comes from existing API routes (reports, orders, tills, stock, tax
 * filing, billing); nothing is estimated here.
 */
export const Dashboard = () => {
  const { user } = useAuth();
  const { tenantId, branchId, branches, currency, memberships } = useWorkspace();
  const [range, setRange] = useState<Range>('today');
  const [report, setReport] = useState<SalesReport | null>(null);
  const [before, setBefore] = useState<SalesReport | null>(null);
  const [orders, setOrders] = useState<CloudOrder[]>([]);
  const [tills, setTills] = useState<Till[]>([]);
  const [lowStock, setLowStock] = useState<StockLevel[]>([]);
  const [requests, setRequests] = useState<InvoiceRequest[]>([]);
  const [filing, setFiling] = useState<FilingSummary | null>(null);
  const [billing, setBilling] = useState<TenantBilling | null>(null);
  const [now, setNow] = useState(0);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Sales for the period and the period before it.
  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    const r = RANGES[range];
    const days = r.from - r.to + 1;
    const q = (from: number, to: number) => `/reports/sales?from=${dayKey(from)}&to=${dayKey(to)}&branchId=${branchId}`;
    Promise.all([dfApi<SalesReport>('get', q(r.from, r.to), tenantId), dfApi<SalesReport>('get', q(r.from + days, r.to + days), tenantId)])
      .then(([a, b]) => {
        if (!live) return;
        setReport(a);
        setBefore(b);
        setError(null);
      })
      .catch((e: unknown) => live && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, range, tick]);

  // Today's orders and the tills: the live part of the page.
  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    Promise.all([
      dfApi<CloudOrder[]>('get', `/branches/${branchId}/orders?date=${dayKey()}`, tenantId),
      dfApi<Till[]>('get', `/terminals?branchId=${encodeURIComponent(branchId)}`, tenantId),
    ])
      .then(([o, t]) => {
        if (!live) return;
        setOrders(o);
        setTills(t);
        setNow(Date.now());
      })
      .catch((e: unknown) => live && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId, tick]);

  // Things that may need attention. Each one is optional: a role that cannot read it simply sees nothing.
  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    const soft = <T,>(p: Promise<T>) => p.catch(() => null);
    void Promise.all([
      soft(dfApi<StockLevel[]>('get', `/branches/${branchId}/stock`, tenantId)),
      soft(dfApi<InvoiceRequest[]>('get', `/branches/${branchId}/invoice-requests`, tenantId)),
      soft(dfApi<FilingSummary>('get', '/tax-filing/summary', tenantId)),
      soft(dfApi<TenantBilling>('get', '/billing/status', tenantId)),
    ]).then(([s, r, f, b]) => {
      if (!live) return;
      setLowStock((s ?? []).filter((x) => x.low));
      setRequests(r ?? []);
      setFiling(f);
      setBilling(b);
    });
    return () => {
      live = false;
    };
  }, [tenantId, branchId, tick]);

  // Refresh every minute.
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  const money = (minor: number) => `${currency} ${formatMinor(minor, 2)}`;
  // KPI cards show whole rupees so big totals fit on one line; Sales reports show the exact amounts.
  const whole = (minor: number) => `${currency} ${Math.round(minor / 100).toLocaleString('en-GB')}`;
  const short = (minor: number) => {
    const v = minor / 100;
    return v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v));
  };
  const r = RANGES[range];
  const branch = branches.find((b) => b.id === branchId);
  const inUse = tills.filter((t) => t.status === 'ACTIVE');
  const isOnline = (t: Till) => !!t.lastSeenAt && now - new Date(t.lastSeenAt).getTime() < ONLINE_MS;
  const online = inUse.filter(isOnline).length;
  const openOrders = orders.filter((o) => o.status === 'OPEN' || o.status === 'SENT');
  const latest = [...orders].sort((a, b) => b.openedAt.localeCompare(a.openedAt)).slice(0, 7);
  const vs = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined ? undefined : { percent: percentChange(a, b), label: r.versus });
  const payTotal = report ? report.byPayment.CASH + report.byPayment.CARD_TERMINAL + report.byPayment.CARD_INTEGRATED : 0;
  const channelTotal = report ? report.byChannel.reduce((n, c) => n + c.salesMinor, 0) : 0;
  const maxItem = Math.max(1, ...(report?.topItems.map((i) => i.salesMinor) ?? []));
  const kitchenAvg = report && report.kitchen.length > 0 ? Math.round(report.kitchen.reduce((n, k) => n + k.averageMinutesToReady * k.tickets, 0) / Math.max(1, report.kitchen.reduce((n, k) => n + k.tickets, 0))) : null;

  // The chart: by hour for one day, by day for longer periods.
  const oneDay = r.from === r.to;
  const chart = report
    ? oneDay
      ? report.byHour.map((h) => ({ key: String(h.hour), label: `${String(h.hour).padStart(2, '0')}:00`, value: h.salesMinor, valueText: short(h.salesMinor), title: `${h.orders} orders, ${money(h.salesMinor)}` }))
      : report.byDay.map((d) => ({
          key: d.date,
          label: range === 'week' ? new Date(`${d.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short' }) : d.date.slice(8),
          value: d.salesMinor,
          valueText: range === 'week' ? short(d.salesMinor) : undefined,
          title: `${day(d.date)}: ${money(d.salesMinor)}, ${d.orders} orders`,
        }))
    : [];

  const alerts: Alert[] = [];
  if (report && report.taxMismatches > 0) alerts.push({ tone: 'danger', icon: AlertTriangle, text: `${report.taxMismatches} orders have till totals that differ from the cloud's tax calculation`, to: PORTAL_ROUTES.ORDERS });
  const lateRequests = requests.filter((x) => x.level === 'OVERDUE' || x.level === 'ESCALATE').length;
  if (lateRequests > 0) alerts.push({ tone: 'danger', icon: FileText, text: `${lateRequests} tax invoice requests are close to or past the time limit`, to: PORTAL_ROUTES.TAX_DOCUMENTS });
  else if (requests.length > 0) alerts.push({ tone: 'warning', icon: FileText, text: `${requests.length} tax invoice requests not issued yet`, to: PORTAL_ROUTES.TAX_DOCUMENTS });
  if (filing && filing.rejected > 0) alerts.push({ tone: 'danger', icon: FileText, text: `${filing.rejected} tax documents rejected by the tax authority`, to: PORTAL_ROUTES.TAX_DOCUMENTS });
  if (filing && filing.dueForManualFiling > 0) alerts.push({ tone: 'warning', icon: FileText, text: `${filing.dueForManualFiling} tax documents are due for manual filing`, to: PORTAL_ROUTES.TAX_DOCUMENTS });
  if (inUse.length > online) alerts.push({ tone: 'warning', icon: Monitor, text: `${inUse.length - online} of ${inUse.length} tills have not been seen in the last 10 minutes`, to: PORTAL_ROUTES.TILLS });
  if (lowStock.length > 0) alerts.push({ tone: 'warning', icon: Boxes, text: `${lowStock.length} stock items are low: ${lowStock.slice(0, 3).map((s) => s.name).join(', ')}${lowStock.length > 3 ? '…' : ''}`, to: PORTAL_ROUTES.STOCK });
  if (billing?.status === 'PAST_DUE') alerts.push({ tone: 'danger', icon: CreditCard, text: `DineFlow payment overdue. Everything works until ${day(billing.graceEndsAt)}`, to: PORTAL_ROUTES.BILLING });
  if (billing?.status === 'TRIAL' && billing.trialEndsAt) alerts.push({ tone: 'info', icon: CreditCard, text: `Free trial ends on ${day(billing.trialEndsAt)}`, to: PORTAL_ROUTES.BILLING });

  if (memberships.length === 0) {
    return (
      <div className="ui-page">
        <PageHeader title={`${greeting()}, ${user?.firstName || 'there'}`} />
        <Panel>
          <EmptyState
            title="Set up your restaurant first"
            text="Create the restaurant, add tax details and a branch. Then add the menu and pair a till."
            action={
              <Link to={`/${PORTAL_ROUTES.SETUP}`} className="btn btn-primary">
                Start setup
              </Link>
            }
          />
        </Panel>
      </div>
    );
  }

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        title={`${greeting()}, ${user?.firstName || 'there'}`}
        description={branch ? `${branch.name}: ${r.label.toLowerCase()} at a glance.` : undefined}
        actions={
          <Tabs<Range> items={(Object.keys(RANGES) as Range[]).map((k) => ({ id: k, label: RANGES[k].label }))} value={range} onChange={setRange} />
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />

      <StatGrid>
        <StatCard label="Sales" value={report ? whole(report.salesMinor) : '…'} delta={vs(report?.salesMinor, before?.salesMinor)} hint={report ? `Tax included ${money(report.taxMinor)}` : undefined} icon={TrendingUp} />
        <StatCard label="Paid orders" value={report?.orders.paid ?? '…'} delta={vs(report?.orders.paid, before?.orders.paid)} icon={Receipt} tone="success" />
        <StatCard
          label="Average order"
          value={report ? whole(report.averageOrderMinor) : '…'}
          delta={vs(report?.averageOrderMinor, before?.averageOrderMinor)}
          icon={ReceiptText}
          tone="info"
        />
        <StatCard label="Open orders now" value={openOrders.length} hint={openOrders.length ? money(openOrders.reduce((n, o) => n + o.totalMinor, 0)) + ' not paid yet' : 'Nothing waiting'} icon={CircleDot} tone="info" />
        <StatCard
          label="Tills online"
          value={`${online} of ${inUse.length}`}
          hint={inUse.length === 0 ? 'No till paired yet' : 'Seen in the last 10 minutes'}
          icon={Monitor}
          tone={inUse.length > 0 && online === inUse.length ? 'success' : 'warning'}
        />
      </StatGrid>

      <div className="dashboard-grid">
        <Panel
          title={oneDay ? 'Sales by hour' : 'Sales by day'}
          description={report ? `${money(report.salesMinor)} from ${report.orders.paid} paid orders · ${report.orders.refunded} refunded · ${report.orders.voided} voided` : undefined}
          actions={
            <Link to={`/${PORTAL_ROUTES.REPORTS}`} className="ui-link">
              Sales reports <ArrowRight size={15} />
            </Link>
          }
        >
          <Bars height={220} items={chart} />
        </Panel>

        <Panel title="Needs attention" flush>
          {alerts.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="All good" text="No late tax invoices, offline tills, low stock or billing issues." />
          ) : (
            <ul className="dashboard-alerts">
              {alerts.map((a) => (
                <li key={a.text}>
                  <Link to={`/${a.to}`}>
                    <span className={`dashboard-alert-icon ui-badge-${a.tone}`}>
                      <a.icon size={16} />
                    </span>
                    <span>{a.text}</span>
                    <ArrowRight size={15} className="dashboard-alert-go" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="dashboard-grid three">
        <Panel title="Best sellers" description={r.label} flush>
          {report && report.topItems.length > 0 ? (
            <table className="ui-table">
              <tbody>
                {report.topItems.slice(0, 6).map((i, n) => (
                  <tr key={i.name}>
                    <td className="dashboard-rank">{n + 1}</td>
                    <td>
                      <span className="strong">{i.name}</span>
                      <ShareBar value={i.salesMinor} max={maxItem} />
                    </td>
                    <td className="num">
                      <span className="strong">{money(i.salesMinor)}</span>
                      <span className="ui-sub">{i.quantity} sold</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title="No sales in this period" />
          )}
        </Panel>

        <Panel title="How customers paid" description={r.label}>
          {report && payTotal > 0 ? (
            <div className="dashboard-mix">
              {(
                [
                  ['Cash', report.byPayment.CASH],
                  ['Card (bank machine)', report.byPayment.CARD_TERMINAL],
                  ['Card (connected provider)', report.byPayment.CARD_INTEGRATED],
                ] as const
              )
                .filter(([, v]) => v > 0)
                .map(([label, v]) => (
                  <div key={label}>
                    <div className="dashboard-mix-row">
                      <span>{label}</span>
                      <span className="strong">{Math.round((v / payTotal) * 100)}%</span>
                    </div>
                    <ShareBar value={v} max={payTotal} />
                    <span className="ui-sub">{money(v)}</span>
                  </div>
                ))}
            </div>
          ) : (
            <EmptyState title="No payments in this period" />
          )}
        </Panel>

        <Panel title="Order types" description={kitchenAvg !== null ? `Kitchen: ${kitchenAvg} min to ready on average` : r.label}>
          {report && channelTotal > 0 ? (
            <div className="dashboard-mix">
              {report.byChannel.map((c) => (
                <div key={c.channel}>
                  <div className="dashboard-mix-row">
                    <span>{CHANNEL_TEXT[c.channel] ?? c.channel}</span>
                    <span className="strong">{c.orders} orders</span>
                  </div>
                  <ShareBar value={c.salesMinor} max={channelTotal} />
                  <span className="ui-sub">{money(c.salesMinor)}</span>
                </div>
              ))}
              {kitchenAvg !== null && (
                <div className="dashboard-kitchen">
                  <ChefHat size={16} />
                  {report.kitchen.map((k) => `${k.station} ${k.averageMinutesToReady} min`).join(' · ')}
                </div>
              )}
            </div>
          ) : (
            <EmptyState title="No orders in this period" />
          )}
        </Panel>
      </div>

      <div className="dashboard-grid">
        <Panel
          title="Recent orders"
          description="Today, newest first. Updates every minute."
          actions={
            <Link to={`/${PORTAL_ROUTES.ORDERS}`} className="ui-link">
              All orders <ArrowRight size={15} />
            </Link>
          }
          flush
        >
          {latest.length === 0 ? (
            <EmptyState icon={Receipt} title="No orders today yet" text="Orders appear here when the tills upload them." />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Time</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <span className="strong">{o.receiptNo}</span>
                      {(o.tableLabel || o.customerName) && <span className="ui-sub">{o.tableLabel ?? o.customerName}</span>}
                    </td>
                    <td className="muted">{clock(o.openedAt)}</td>
                    <td>{CHANNEL_TEXT[o.channel] ?? o.channel}</td>
                    <td>
                      <Badge tone={ORDER_TONE[o.status] ?? 'neutral'}>{statusText(o.status)}</Badge>
                    </td>
                    <td className="num strong">{money(o.totalMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel
          title="Tills"
          actions={
            <Link to={`/${PORTAL_ROUTES.TILLS}`} className="ui-link">
              Manage <ArrowRight size={15} />
            </Link>
          }
          flush
        >
          {tills.length === 0 ? (
            <EmptyState icon={Monitor} title="No tills yet" text="Add a till and pair it with its code." />
          ) : (
            <ul className="dashboard-tills">
              {tills.map((t) => {
                const on = t.status === 'ACTIVE' && isOnline(t);
                return (
                  <li key={t.id}>
                    <span className={`dashboard-dot ${t.status !== 'ACTIVE' ? 'off' : on ? 'on' : 'warn'}`} />
                    <div>
                      <span className="strong">{t.name}</span>
                      <span className="ui-sub">
                        {t.code}
                        {t.appVersion ? ` · v${t.appVersion}` : ''}
                      </span>
                    </div>
                    <span className="dashboard-till-state">
                      {t.status === 'UNPAIRED' ? (
                        <Badge tone="warning">Not paired</Badge>
                      ) : t.status !== 'ACTIVE' ? (
                        <Badge>{t.status === 'LOST' ? 'Lost' : 'Disabled'}</Badge>
                      ) : on ? (
                        <Badge tone="success">Online</Badge>
                      ) : (
                        <span className="muted">{t.lastSeenAt ? `Seen ${ago(t.lastSeenAt)}` : 'Never seen'}</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="dashboard-quick">
            <Link to={`/${PORTAL_ROUTES.MENU}`} className="btn btn-outline btn-sm">
              Menu
            </Link>
            <Link to={`/${PORTAL_ROUTES.STAFF}`} className="btn btn-outline btn-sm">
              Staff & PINs
            </Link>
            <Link to={`/${PORTAL_ROUTES.REPORTS}`} className="btn btn-outline btn-sm">
              <BarChart3 size={15} />
              Reports
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  );
};

export default Dashboard;

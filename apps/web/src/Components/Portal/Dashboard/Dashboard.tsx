import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatMinor } from '@dineflow/tax-core';
import { ArrowRight, BarChart3, BookOpen, CircleDot, Monitor, Receipt, TrendingUp, Users } from 'lucide-react';
import { useAuth } from '../../../Context/useAuth';
import { dfApi } from '../../../API/dineflowApi';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import { useWorkspace } from '../Workspace/workspace-context';
import { Badge, Bars, EmptyState, ErrorBanner, PageHeader, Panel, StatCard, StatGrid } from '../UI/ui';
import { clock } from '../UI/format';
import { CHANNEL_TEXT, dayKey, type SalesReport } from '../BackOffice/reports.types';
import { ORDER_TONE, statusText, type CloudOrder } from '../Orders/orders.types';
import './Dashboard.scss';

interface TillSeen {
  status: string;
  lastSeenAt: string | null;
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

/** Today at the chosen branch: sales, orders, tills, the last 7 days and the latest orders. */
export const Dashboard = () => {
  const { user } = useAuth();
  const { tenantId, branchId, branches, currency, memberships } = useWorkspace();
  const [today, setToday] = useState<SalesReport | null>(null);
  const [week, setWeek] = useState<SalesReport | null>(null);
  const [orders, setOrders] = useState<CloudOrder[]>([]);
  const [tills, setTills] = useState<TillSeen[]>([]);
  const [now, setNow] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId || !branchId) return;
    let live = true;
    const q = (from: string) => `/reports/sales?from=${from}&to=${dayKey()}&branchId=${branchId}`;
    Promise.all([
      dfApi<SalesReport>('get', q(dayKey()), tenantId),
      dfApi<SalesReport>('get', q(dayKey(6)), tenantId),
      dfApi<CloudOrder[]>('get', `/branches/${branchId}/orders?date=${dayKey()}`, tenantId),
      dfApi<TillSeen[]>('get', `/terminals?branchId=${encodeURIComponent(branchId)}`, tenantId),
    ])
      .then(([t, w, o, tl]) => {
        if (!live) return;
        setToday(t);
        setWeek(w);
        setOrders(o);
        setTills(tl);
        setNow(Date.now());
        setError(null);
      })
      .catch((e: unknown) => live && setError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
  }, [tenantId, branchId]);

  const money = (minor: number) => `${currency} ${formatMinor(minor, 2)}`;
  const branch = branches.find((b) => b.id === branchId);
  const inUse = tills.filter((t) => t.status === 'ACTIVE');
  const online = inUse.filter((t) => t.lastSeenAt && now - new Date(t.lastSeenAt).getTime() < 10 * 60_000).length;
  const latest = [...orders].sort((a, b) => b.openedAt.localeCompare(a.openedAt)).slice(0, 6);
  const noRestaurant = memberships.length === 0;

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
        title={`${greeting()}, ${user?.firstName || 'there'}`}
        description={branch ? `Here is how ${branch.name} is doing today.` : 'Run your restaurant from here.'}
        actions={
          <Link to={`/${PORTAL_ROUTES.REPORTS}`} className="btn btn-outline">
            <BarChart3 size={18} />
            Sales reports
          </Link>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />

      {noRestaurant ? (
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
      ) : (
        <>
          <StatGrid>
            <StatCard label="Sales today" value={today ? money(today.salesMinor) : '…'} hint={today ? `Tax included ${money(today.taxMinor)}` : undefined} icon={TrendingUp} />
            <StatCard label="Paid orders" value={today?.orders.paid ?? '…'} hint={today ? `Average ${money(today.averageOrderMinor)}` : undefined} icon={Receipt} tone="success" />
            <StatCard label="Open orders" value={today?.orders.open ?? '…'} hint="Not paid yet" icon={CircleDot} tone="info" />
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
              title="Sales, last 7 days"
              description={week ? `${money(week.salesMinor)} from ${week.orders.paid} paid orders` : undefined}
              actions={
                <Link to={`/${PORTAL_ROUTES.REPORTS}`} className="ui-link">
                  Details <ArrowRight size={15} />
                </Link>
              }
            >
              <Bars
                height={200}
                items={(week?.byDay ?? []).map((d) => ({
                  key: d.date,
                  label: new Date(`${d.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short' }),
                  value: d.salesMinor,
                  title: `${d.date}: ${money(d.salesMinor)}`,
                }))}
              />
            </Panel>

            <Panel title="Best sellers this week" flush>
              {week && week.topItems.length > 0 ? (
                <table className="ui-table">
                  <tbody>
                    {week.topItems.slice(0, 5).map((i, n) => (
                      <tr key={i.name}>
                        <td className="muted">{n + 1}</td>
                        <td className="strong">{i.name}</td>
                        <td className="num muted">{i.quantity} sold</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <EmptyState title="No sales yet this week" />
              )}
            </Panel>
          </div>

          <div className="dashboard-grid">
            <Panel
              title="Latest orders"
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
                  <tbody>
                    {latest.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <span className="strong">{o.receiptNo}</span>
                          <span className="ui-sub">
                            {CHANNEL_TEXT[o.channel] ?? o.channel}
                            {o.tableLabel || o.customerName ? ` · ${o.tableLabel ?? o.customerName}` : ''}
                          </span>
                        </td>
                        <td className="muted">{clock(o.openedAt)}</td>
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

            <Panel title="Quick actions">
              <div className="dashboard-actions">
                <Link to={`/${PORTAL_ROUTES.MENU}`}>
                  <BookOpen size={18} />
                  Change the menu
                </Link>
                <Link to={`/${PORTAL_ROUTES.TILLS}`}>
                  <Monitor size={18} />
                  Add or pair a till
                </Link>
                <Link to={`/${PORTAL_ROUTES.STAFF}`}>
                  <Users size={18} />
                  Staff & PINs
                </Link>
                <Link to={`/${PORTAL_ROUTES.TAX_DOCUMENTS}`}>
                  <Receipt size={18} />
                  Tax invoices
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
};

export default Dashboard;

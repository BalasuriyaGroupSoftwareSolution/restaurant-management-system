import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Crown, Repeat, ShoppingBag, UserCheck, UserMinus, UserPlus, Users, Wallet } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { DetailList, ErrorBanner, Loading, PageHeader, Panel, ShareBar, StatCard, StatGrid, Tabs } from '../UI/ui';
import { money } from '../UI/format';
import type { CustomerSummary } from './customers.types';
import './Customers.scss';

type Period = '7' | '30' | '90';

/** Customer dashboard: how many customers, how many come back, and what they spend. */
export const CustomerDashboardPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const [period, setPeriod] = useState<Period>('30');
  const [summary, setSummary] = useState<CustomerSummary | null>(null);
  const [segments, setSegments] = useState<{ name: string; members: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    dfApi<CustomerSummary>('get', `/customers/summary?days=${period}`, tenantId)
      .then((s) => {
        if (!live) return;
        setSummary(s);
        setError(null);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    dfApi<{ name: string; members: number; key: string | null }[]>('get', '/customer-segments', tenantId)
      .then((s) => live && setSegments(s))
      .catch(() => live && setSegments(null));
    return () => {
      live = false;
    };
  }, [tenantId, period]);

  const m = (minor: number) => money(minor, currency);
  const s = summary;
  const vip = segments?.find((x) => x.name.toLowerCase() === 'vip');

  return (
    <div className="ui-page">
      <PageHeader
        title="Customers"
        description="Saved customers and how they buy. Only paid orders count as purchases; voided, refunded and unpaid orders do not."
        actions={
          <>
            <Tabs<Period>
              items={[
                { id: '7', label: '7 days' },
                { id: '30', label: '30 days' },
                { id: '90', label: '90 days' },
              ]}
              value={period}
              onChange={setPeriod}
            />
            <Link to="/customers/all" className="btn btn-primary">
              <Users size={18} />
              All customers
            </Link>
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {!s ? (
        !error && <Loading />
      ) : (
        <>
          <StatGrid>
            <StatCard label="Total customers" value={s.totalCustomers} hint={`${s.marketingConsent} agreed to offers`} icon={Users} />
            <StatCard label="New customers" value={s.newCustomers} hint={`Saved in the last ${s.days} days`} icon={UserPlus} tone="info" />
            <StatCard label="Active customers" value={s.activeCustomers} hint={`Bought in the last ${s.activeDays} days`} icon={UserCheck} tone="success" />
            <StatCard label="Inactive customers" value={s.inactiveCustomers} hint={`No purchase in ${s.activeDays} days${s.deactivatedCustomers ? `; ${s.deactivatedCustomers} deactivated` : ''}`} icon={UserMinus} tone="warning" />
          </StatGrid>
          <StatGrid>
            <StatCard label="Repeat customers" value={s.repeatCustomers} hint={`Of ${s.customersWithPurchases} who bought at least once`} icon={Repeat} tone="info" />
            <StatCard label="VIP customers" value={vip ? vip.members : '—'} hint={vip ? 'From the VIP segment rule' : 'Set up in Customer segments'} icon={Crown} tone="gold" />
            <StatCard label="Average spend per customer" value={m(s.averageSpendPerCustomerMinor)} hint={`Average order ${m(s.averageOrderMinor)}`} icon={Wallet} tone="success" />
            <StatCard label="Customer purchases" value={s.totalPurchases} hint={`Worth ${m(s.totalSpendMinor)} in total`} icon={ShoppingBag} />
          </StatGrid>
          <div className="cust-grid">
            <Panel title="Retention" description={`Customers who bought in the ${s.days} days before this period, and came back in the last ${s.days} days.`}>
              {s.retention.percent === null ? (
                <p className="muted">No customer purchases in the earlier period yet, so there is nothing to compare.</p>
              ) : (
                <>
                  <div className="ui-stat-value">{s.retention.percent}%</div>
                  <ShareBar value={s.retention.returned} max={s.retention.previousPeriodCustomers} />
                  <p className="cust-sub">
                    {s.retention.returned} of {s.retention.previousPeriodCustomers} came back.
                  </p>
                </>
              )}
            </Panel>
            <Panel title={`Known customers vs walk-ins, last ${s.days} days`} description="Paid orders where the till linked a saved customer.">
              <DetailList
                items={[
                  { label: 'All paid orders', value: `${s.period.orders} (${m(s.period.salesMinor)})` },
                  { label: 'With a saved customer', value: `${s.period.knownCustomerOrders} (${m(s.period.knownCustomerSalesMinor)})` },
                  { label: 'Share of sales', value: s.period.salesMinor ? `${Math.round((s.period.knownCustomerSalesMinor / s.period.salesMinor) * 100)}%` : '—' },
                ]}
              />
            </Panel>
          </div>
        </>
      )}
    </div>
  );
};

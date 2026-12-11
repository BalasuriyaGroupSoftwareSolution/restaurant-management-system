import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgePercent, CircleDollarSign, Clock, FilePen, Plus, Receipt, TicketPercent } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, StatCard, StatGrid } from '../UI/ui';
import { money } from '../UI/format';
import { namesOf, useCatalog } from './catalog';
import { rewardText, STATE_TEXT, STATE_TONE, type Promotion, type PromotionSummary } from './promotions.types';
import '../Customers/Customers.scss';
import './Promotions.scss';

/** Promotions at a glance: what is running, what waits for approval, and what has been given. */
export const PromotionDashboardPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const catalog = useCatalog(tenantId);
  const [summary, setSummary] = useState<PromotionSummary | null>(null);
  const [waiting, setWaiting] = useState<Promotion[]>([]);
  const [running, setRunning] = useState<Promotion[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    Promise.all([
      dfApi<PromotionSummary>('get', '/promotions/summary', tenantId),
      dfApi<{ items: Promotion[] }>('get', '/promotions?status=PENDING_APPROVAL&limit=10', tenantId),
      dfApi<{ items: Promotion[] }>('get', '/promotions?status=ACTIVE&limit=10', tenantId),
    ])
      .then(([s, w, r]) => {
        if (!live) return;
        setSummary(s);
        setWaiting(w.items);
        setRunning(r.items);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [tenantId]);

  const names = namesOf(catalog);
  const list = (items: Promotion[]) => (
    <table className="ui-table cust-table">
      <tbody>
        {items.map((p) => (
          <tr key={p.id}>
            <td>
              <Link to={`/promotions/all/${p.id}`} className="strong">
                {p.name}
              </Link>
              <div className="cust-sub">{rewardText(p.reward, names, currency)}</div>
            </td>
            <td className="num">{p.usage.redemptions} used</td>
            <td className="num">
              <Badge tone={STATE_TONE[p.state]}>{STATE_TEXT[p.state]}</Badge>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="ui-page">
      <PageHeader
        title="Promotions"
        description="Automatic discounts, free items and combo prices that the tills apply by themselves."
        actions={
          <Link to="/promotions/new" className="btn btn-primary">
            <Plus size={18} /> Create promotion
          </Link>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <StatGrid>
        <StatCard label="Active now" value={summary?.active ?? '—'} icon={BadgePercent} tone="success" />
        <StatCard label="Waiting for approval" value={summary?.pendingApproval ?? '—'} icon={Clock} tone="warning" />
        <StatCard label="Drafts" value={summary?.drafts ?? '—'} icon={FilePen} />
        <StatCard label="Expired or ended" value={summary?.expired ?? '—'} icon={TicketPercent} />
        <StatCard label="Times used" value={summary?.redemptions ?? '—'} icon={Receipt} hint="Orders the cloud has checked" />
        <StatCard label="Discount given" value={summary ? money(summary.discountMinor, currency) : '—'} icon={CircleDollarSign} hint="This is a cost, not proof of extra profit" />
      </StatGrid>
      <Panel title="Waiting for approval" flush>
        {waiting.length ? list(waiting) : <EmptyState title="Nothing waiting" text="Promotions sent for approval show here." />}
      </Panel>
      <Panel title="Running now" flush actions={<Link to="/promotions/all">All promotions</Link>}>
        {running.length ? list(running) : <EmptyState icon={BadgePercent} title="No active promotions" text="Create a promotion and have it approved to start." />}
      </Panel>
    </div>
  );
};

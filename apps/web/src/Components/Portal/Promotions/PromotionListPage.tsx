import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, Search, TicketPercent } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, Tabs, Toolbar } from '../UI/ui';
import { day, money } from '../UI/format';
import { namesOf, useCatalog } from './catalog';
import { rewardText, STATE_TEXT, STATE_TONE, TYPE_LABEL, type Promotion } from './promotions.types';
import '../Customers/Customers.scss';
import './Promotions.scss';

type Filter = 'ACTIVE' | 'PENDING_APPROVAL' | 'DRAFT' | 'PAUSED' | 'EXPIRED' | 'ENDED' | 'ARCHIVED' | 'ALL';

/** Every promotion, by status, with what each one has given so far. */
export const PromotionListPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const navigate = useNavigate();
  const catalog = useCatalog(tenantId);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ items: Promotion[]; total: number; limit: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    const params = new URLSearchParams({ status: filter, page: String(page), limit: '25' });
    if (query) params.set('search', query);
    dfApi<{ items: Promotion[]; total: number; limit: number }>('get', `/promotions?${params}`, tenantId)
      .then((r) => {
        if (!live) return;
        setResult(r);
        setError(null);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [tenantId, filter, page, query]);

  const rows = result?.items ?? [];
  const names = namesOf(catalog);
  const pages = result ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;

  return (
    <div className="ui-page">
      <PageHeader
        title="All promotions"
        description="Only active, approved promotions reach the tills. Discounts given count orders the cloud has checked."
        actions={
          <Link to="/promotions/new" className="btn btn-primary">
            <Plus size={18} /> Create promotion
          </Link>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      <Panel flush>
        <Toolbar>
          <Tabs<Filter>
            items={[
              { id: 'ALL', label: 'All' },
              { id: 'ACTIVE', label: 'Active' },
              { id: 'PENDING_APPROVAL', label: 'Waiting approval' },
              { id: 'DRAFT', label: 'Drafts' },
              { id: 'PAUSED', label: 'Paused' },
              { id: 'EXPIRED', label: 'Expired' },
              { id: 'ENDED', label: 'Ended' },
              { id: 'ARCHIVED', label: 'Archived' },
            ]}
            value={filter}
            onChange={(f) => {
              setFilter(f);
              setPage(1);
            }}
          />
          <div className="ui-toolbar-right ui-search">
            <Search size={16} />
            <input aria-label="Search promotions" placeholder="Name or coupon code" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </Toolbar>
        <table className="ui-table cust-table">
          <thead>
            <tr>
              <th>Promotion</th>
              <th>Type</th>
              <th>Dates</th>
              <th className="num">Used</th>
              <th className="num">Discount given</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => navigate(`/promotions/all/${p.id}`)}>
                <td>
                  <Link to={`/promotions/all/${p.id}`} className="strong" onClick={(e) => e.stopPropagation()}>
                    {p.name}
                  </Link>
                  <div className="cust-sub">{rewardText(p.reward, names, currency)}</div>
                </td>
                <td>{TYPE_LABEL[p.type]}</td>
                <td>{p.startsOn || p.endsOn ? `${p.startsOn ? day(p.startsOn) : '…'} – ${p.endsOn ? day(p.endsOn) : '…'}` : <span className="muted">No end</span>}</td>
                <td className="num">{p.usage.redemptions}</td>
                <td className="num strong">{money(p.usage.discountMinor, currency)}</td>
                <td>
                  <Badge tone={STATE_TONE[p.state]}>{STATE_TEXT[p.state]}</Badge>
                  <div className="cust-sub">v{p.version}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {result && rows.length === 0 && (
          <EmptyState
            icon={TicketPercent}
            title="No promotions here"
            text="Create one to give automatic discounts, free items or combo prices on the tills."
            action={
              <Link to="/promotions/new" className="btn btn-primary">
                Create promotion
              </Link>
            }
          />
        )}
        {result && result.total > result.limit && (
          <div className="cust-pager">
            Page {page} of {pages}
            <button type="button" className="ui-icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              <ChevronLeft size={16} />
            </button>
            <button type="button" className="ui-icon-btn" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </Panel>
    </div>
  );
};

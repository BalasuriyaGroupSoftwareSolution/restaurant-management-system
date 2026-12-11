import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, Search, UserRound } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, EmptyState, ErrorBanner, Notice, PageHeader, Panel, Tabs, Toolbar } from '../UI/ui';
import { day, money } from '../UI/format';
import { CustomerForm } from './CustomerForm';
import { STATUS_TEXT, STATUS_TONE, type Customer, type CustomerRow, type Page, type Segment } from './customers.types';
import './Customers.scss';

type StatusFilter = 'ACTIVE' | 'INACTIVE' | 'ALL';
type Sort = 'name' | 'code' | 'createdAt' | 'lastPurchaseAt' | 'totalSpendMinor' | 'orders';
const SORTS: { id: Sort; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'totalSpendMinor', label: 'Most spent' },
  { id: 'orders', label: 'Most orders' },
  { id: 'lastPurchaseAt', label: 'Last purchase' },
  { id: 'createdAt', label: 'Newest' },
  { id: 'code', label: 'Customer number' },
];

/** Every saved customer, with search, filters, sorting and pages. */
export const CustomerListPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const navigate = useNavigate();
  const [status, setStatus] = useState<StatusFilter>('ACTIVE');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [repeatOnly, setRepeatOnly] = useState(false);
  const [consentOnly, setConsentOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [urlParams, setUrlParams] = useSearchParams();
  const segment = urlParams.get('segment') ?? '';
  const [groups, setGroups] = useState<Segment[]>([]);
  const [result, setResult] = useState<Page<CustomerRow> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // Search 300 ms after the last key press.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!tenantId) return;
    void dfApi<Segment[]>('get', '/customer-segments', tenantId)
      .then(setGroups)
      .catch(() => setGroups([]));
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    const params = new URLSearchParams({ status, sort, page: String(page), limit: '25' });
    if (query) params.set('search', query);
    if (repeatOnly) params.set('minOrders', '2');
    if (consentOnly) params.set('marketingConsent', 'true');
    if (segment) params.set('segment', segment);
    dfApi<Page<CustomerRow>>('get', `/customers?${params}`, tenantId)
      .then((r) => {
        if (!live) return;
        setResult(r);
        setError(null);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [tenantId, status, sort, page, query, repeatOnly, consentOnly, segment]);

  const rows = result?.data ?? [];
  const resetPage = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };

  return (
    <div className="ui-page">
      <PageHeader
        title="All customers"
        description="Customers saved in the back office or on the tills. Every branch shares them. Spending counts paid orders only."
        actions={
          <button type="button" className="btn btn-primary" disabled={!tenantId} onClick={() => setAdding(true)}>
            <Plus size={18} />
            Add customer
          </button>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {done && (
        <Notice tone="success" onClose={() => setDone(null)}>
          {done}
        </Notice>
      )}
      <Panel flush>
        <Toolbar>
          <Tabs<StatusFilter>
            items={[
              { id: 'ACTIVE', label: 'Active' },
              { id: 'INACTIVE', label: 'Deactivated' },
              { id: 'ALL', label: 'All' },
            ]}
            value={status}
            onChange={resetPage(setStatus)}
          />
          <label className="cust-check">
            <input type="checkbox" checked={repeatOnly} onChange={(e) => resetPage(setRepeatOnly)(e.target.checked)} />
            Repeat customers
          </label>
          <label className="cust-check">
            <input type="checkbox" checked={consentOnly} onChange={(e) => resetPage(setConsentOnly)(e.target.checked)} />
            Agreed to offers
          </label>
          <select
            aria-label="Customer group"
            value={segment}
            onChange={(e) => {
              setUrlParams(e.target.value ? { segment: e.target.value } : {});
              setPage(1);
            }}
          >
            <option value="">All groups</option>
            {groups
              .filter((g) => g.active)
              .map((g) => (
                <option key={g.key} value={g.key}>
                  {g.name} ({g.members})
                </option>
              ))}
          </select>
          <select aria-label="Sort by" value={sort} onChange={(e) => resetPage(setSort)(e.target.value as Sort)}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                Sort: {s.label}
              </option>
            ))}
          </select>
          <div className="ui-toolbar-right ui-search">
            <Search size={16} />
            <input aria-label="Search customers" placeholder="Name, phone, e-mail or C00012" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </Toolbar>
        <table className="ui-table cust-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th className="num">Orders</th>
              <th className="num">Spent</th>
              <th>Last purchase</th>
              <th>Since</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="clickable" onClick={() => navigate(`/customers/all/${c.id}`)}>
                <td>
                  <Link to={`/customers/all/${c.id}`} className="strong" onClick={(e) => e.stopPropagation()}>
                    {c.name}
                  </Link>
                  <div className="cust-sub">
                    {c.code}
                    {c.marketingConsent && <Badge tone="info">Offers OK</Badge>}
                    {c.segments.map((k) => (
                      <Badge key={k} tone="gold">
                        {groups.find((g) => g.key === k)?.name ?? k}
                      </Badge>
                    ))}
                  </div>
                </td>
                <td>{c.phone}</td>
                <td className="num">{c.orders}</td>
                <td className="num strong">{money(c.totalSpendMinor, currency)}</td>
                <td>{c.lastPurchaseAt ? day(c.lastPurchaseAt) : <span className="muted">Never</span>}</td>
                <td>{day(c.createdAt)}</td>
                <td>
                  <Badge tone={STATUS_TONE[c.status]}>{STATUS_TEXT[c.status]}</Badge>
                </td>
              </tr>
            ))}
            {result && rows.length === 0 && (
              <tr>
                <td colSpan={7} className="ui-table-empty">
                  <EmptyState
                    icon={UserRound}
                    title={query || repeatOnly || consentOnly || segment ? 'No customers match' : 'No customers yet'}
                    text={query || repeatOnly || consentOnly || segment ? 'Try another search or filter.' : 'Add a customer here, or on the till with Customer / details.'}
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {result && result.totalPages > 1 && (
          <div className="cust-pager">
            <span>
              {(result.page - 1) * result.limit + 1} to {Math.min(result.total, result.page * result.limit)} of {result.total}
            </span>
            <button type="button" className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              <ChevronLeft size={16} />
            </button>
            <button type="button" className="btn btn-outline btn-sm" disabled={page >= result.totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </Panel>
      {adding && (
        <CustomerForm
          tenantId={tenantId}
          customer={null}
          open
          onClose={() => setAdding(false)}
          onSaved={(c: Customer) => {
            setAdding(false);
            setDone(`${c.name} saved as ${c.code}.`);
            setPage(1);
            setSearch(c.phone);
          }}
        />
      )}
    </div>
  );
};

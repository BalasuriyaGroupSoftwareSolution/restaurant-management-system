import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ExternalLink, PauseCircle, PlayCircle, Plus, RefreshCw, Search } from 'lucide-react';
import { PlatformRole, SubscriptionStatus } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { day, dayTime, errorText, STATUS_LABEL, usePlatformMe } from './platform';
import { StatusBadge } from './StatusBadge';
import { Drawer, EmptyState, ErrorBanner, Field, FieldRow, Notice, PageHeader, Panel, RowMenu, Tabs, Toolbar } from '../UI/ui';
import '../Menu/Menu.scss';

interface Row {
  id: string;
  name: string;
  slug: string;
  status: SubscriptionStatus | null;
  planName: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  branches: number;
  tills: number;
  lastSeenAt: string | null;
  lastUploadAt: string | null;
  ownerEmail: string | null;
}

interface Plan {
  code: string;
  name: string;
  active: boolean;
}

/** When the restaurant must pay next, whatever its status. */
function nextDate(r: Row): string {
  if (r.status === 'PAST_DUE' || r.status === 'SUSPENDED') return r.graceEndsAt ? `grace ends ${day(r.graceEndsAt)}` : '';
  if (r.status === 'TRIAL') return `trial ends ${day(r.trialEndsAt)}`;
  if (r.status === 'ACTIVE') return `paid to ${day(r.currentPeriodEnd)}`;
  return '';
}

/**
 * Platform > Restaurants: every restaurant on DineFlow Cloud with its plan,
 * status, tills and last upload. SUPER admins can add a restaurant here.
 */
export const PlatformTenantsPage = () => {
  const me = usePlatformMe();
  const [rows, setRows] = useState<Row[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', ownerEmail: '', planCode: 'BUSINESS', trialDays: '14' });

  useEffect(() => {
    let live = true;
    const q = new URLSearchParams();
    if (search.trim()) q.set('search', search.trim());
    if (status) q.set('status', status);
    const timer = setTimeout(() => {
      dfApi<Row[]>('get', `/platform/tenants?${q.toString()}`)
        .then((r) => live && (setRows(r), setError(null)))
        .catch((e: unknown) => live && setError(errorText(e)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [search, status, tick]);

  useEffect(() => {
    dfApi<Plan[]>('get', '/platform/plans').then(setPlans).catch(() => undefined);
  }, []);

  const isSuper = me?.role === PlatformRole.SUPER;

  const create = async () => {
    try {
      await dfApi('post', '/platform/tenants', null, {
        name: form.name.trim(),
        ownerEmail: form.ownerEmail.trim(),
        planCode: form.planCode,
        trialDays: Number(form.trialDays),
        countryCode: 'LK',
        currencyCode: 'LKR',
        timeZone: 'Asia/Colombo',
      });
      setNotice(`${form.name.trim()} is set up. ${form.ownerEmail.trim()} can now sign in and open Restaurant setup.`);
      setForm({ ...form, name: '', ownerEmail: '' });
      setTick((t) => t + 1);
      setError(null);
      setAdding(false);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const runDailyCheck = async () => {
    try {
      const r = await dfApi<{ checked: number; changes: unknown[]; reminders: unknown[] }>('post', '/platform/daily-check', null, {});
      setNotice(`Daily check done: ${r.checked} subscriptions checked, ${r.changes.length} changed, ${r.reminders.length} reminders sent.`);
      setTick((t) => t + 1);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const toggleTenantStatus = async (restaurant: Row) => {
    const reactivate = restaurant.status === SubscriptionStatus.SUSPENDED || restaurant.status === SubscriptionStatus.CANCELLED;
    const action = reactivate ? 'reactivate' : 'suspend';
    const reason = window.prompt(`Reason to ${action} ${restaurant.name}:`);
    if (!reason || reason.trim().length < 3) return;
    if (!window.confirm(`${reactivate ? 'Reactivate' : 'Suspend'} ${restaurant.name}? The owner will be notified.`)) return;

    try {
      await dfApi('post', `/platform/tenants/${restaurant.id}/${action}`, null, { reason: reason.trim() });
      setNotice(`${restaurant.name} ${reactivate ? 'reactivated' : 'suspended'}.`);
      setError(null);
      setTick((t) => t + 1);
    } catch (e) {
      setNotice(null);
      setError(errorText(e));
    }
  };

  const isStopped = (r: Row) => r.status === SubscriptionStatus.SUSPENDED || r.status === SubscriptionStatus.CANCELLED;

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Balasuriya Group"
        title="Restaurants"
        description={me ? `Every restaurant on DineFlow. Sign-up: ${me.settings.signupMode === 'trial' ? `open, ${me.settings.trialDays}-day trial` : 'invite only'}.` : 'Every restaurant on DineFlow.'}
        actions={
          isSuper && (
            <>
              <button type="button" className="btn btn-outline" title="Runs by itself every night at 00:30" onClick={() => void runDailyCheck()}>
                <RefreshCw size={16} />
                Run daily check now
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
                <Plus size={18} />
                New restaurant
              </button>
            </>
          )
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}

      <Panel flush>
        <Toolbar>
          <Tabs
            items={[{ id: '', label: 'All' }, ...Object.values(SubscriptionStatus).map((st) => ({ id: st as string, label: STATUS_LABEL[st] }))]}
            value={status}
            onChange={setStatus}
          />
          <div className="ui-toolbar-right ui-search">
            <Search size={16} />
            <input aria-label="Search restaurants" value={search} placeholder="Name or slug" onChange={(e) => setSearch(e.target.value)} />
          </div>
        </Toolbar>
        <table className="ui-table">
          <thead>
            <tr>
              <th>Restaurant</th>
              <th>Owner</th>
              <th>Plan</th>
              <th>Status</th>
              <th>Next date</th>
              <th className="num">Branches</th>
              <th className="num">Tills</th>
              <th>Last upload</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={`/platform/tenants/${r.id}`} className="strong ui-row-link">
                    {r.name}
                  </Link>
                  <span className="ui-sub">{r.slug}</span>
                </td>
                <td className="muted">{r.ownerEmail}</td>
                <td>{r.planName ?? ''}</td>
                <td>
                  <StatusBadge status={r.status} />
                </td>
                <td>{nextDate(r)}</td>
                <td className="num">{r.branches}</td>
                <td className="num">{r.tills}</td>
                <td className="muted">{dayTime(r.lastUploadAt)}</td>
                <td className="actions">
                  <RowMenu
                    label={`Actions for ${r.name}`}
                    items={[
                      { label: 'Open', icon: ExternalLink, onClick: () => navigate(`/platform/tenants/${r.id}`) },
                      { label: 'Reactivate', icon: PlayCircle, onClick: () => void toggleTenantStatus(r), hidden: !isSuper || !r.status || !isStopped(r) },
                      { label: 'Suspend', icon: PauseCircle, danger: true, onClick: () => void toggleTenantStatus(r), hidden: !isSuper || !r.status || isStopped(r) },
                    ]}
                  />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="ui-table-empty">
                  <EmptyState title="No restaurants match" text="Try another status or search." />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>

      <Drawer
        open={adding}
        title="New restaurant"
        description="The owner must first sign up on this website with their email. They become the OWNER and start on a trial of the plan you choose."
        onClose={() => setAdding(false)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={form.name.trim().length < 2 || !form.ownerEmail.includes('@')} onClick={() => void create()}>
              Create restaurant
            </button>
          </>
        }
      >
        <Field label="Restaurant name">
          <input value={form.name} maxLength={120} placeholder="Ceylon Spice Kitchen" onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Owner email" hint="The email they signed up with.">
          <input type="email" value={form.ownerEmail} placeholder="owner@example.lk" onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
        </Field>
        <FieldRow>
          <Field label="Plan">
            <select value={form.planCode} onChange={(e) => setForm({ ...form, planCode: e.target.value })}>
              {plans
                .filter((p) => p.active)
                .map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Trial days" hint="0 if they have already paid; then record the payment.">
            <input type="number" min={0} max={365} value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} />
          </Field>
        </FieldRow>
      </Drawer>
    </div>
  );
};

export default PlatformTenantsPage;

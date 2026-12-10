import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PlatformRole, SubscriptionStatus } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { day, dayTime, errorText, STATUS_LABEL, usePlatformMe } from './platform';
import { StatusBadge } from './StatusBadge';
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

  return (
    <main className="container menu-page">
      <div className="card menu-toolbar">
        <label>
          Search
          <input value={search} placeholder="Name or slug" onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {Object.values(SubscriptionStatus).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        {me && (
          <label>
            Sign-up mode
            <span>{me.settings.signupMode === 'trial' ? `Open: ${me.settings.trialDays}-day trial` : 'Invite only'}</span>
          </label>
        )}
        {isSuper && (
          <button type="button" className="btn btn-outline" title="Runs by itself every night at 00:30" onClick={() => void runDailyCheck()}>
            Run daily check now
          </button>
        )}
      </div>

      {error && (
        <div className="menu-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      )}

      <div className="card">
        <h3>Restaurants ({rows.length})</h3>
        <div className="table-responsive">
          <table className="menu-table">
            <thead>
              <tr>
                <th>Restaurant</th>
                <th>Owner</th>
                <th>Plan</th>
                <th>Status</th>
                <th>Next date</th>
                <th>Branches</th>
                <th>Tills</th>
                <th>Last upload</th>
                {isSuper && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={`/platform/tenants/${r.id}`}>{r.name}</Link>
                    <div className="muted">{r.slug}</div>
                  </td>
                  <td>{r.ownerEmail}</td>
                  <td>{r.planName ?? ''}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td>{nextDate(r)}</td>
                  <td>{r.branches}</td>
                  <td>{r.tills}</td>
                  <td>{dayTime(r.lastUploadAt)}</td>
                  {isSuper && (
                    <td>
                      {r.status ? (
                        <button
                          type="button"
                          className={r.status === SubscriptionStatus.SUSPENDED || r.status === SubscriptionStatus.CANCELLED ? 'btn btn-success' : 'btn btn-danger'}
                          onClick={() => void toggleTenantStatus(r)}
                        >
                          {r.status === SubscriptionStatus.SUSPENDED || r.status === SubscriptionStatus.CANCELLED ? 'Reactivate' : 'Suspend'}
                        </button>
                      ) : (
                        <span className="muted">No subscription</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={isSuper ? 9 : 8}>No restaurants match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isSuper && (
        <div className="card">
          <h3>New restaurant</h3>
          <p>
            The owner must first sign up on this website with their email. Then fill this in; they become the OWNER and start on a
            trial of the plan you choose. Use 0 trial days if they have already paid, then record the payment.
          </p>
          <div className="menu-toolbar">
            <label>
              Restaurant name
              <input value={form.name} maxLength={120} placeholder="Ceylon Spice Kitchen" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              Owner email
              <input type="email" value={form.ownerEmail} placeholder="owner@example.lk" onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
            </label>
            <label>
              Plan
              <select value={form.planCode} onChange={(e) => setForm({ ...form, planCode: e.target.value })}>
                {plans
                  .filter((p) => p.active)
                  .map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Trial days
              <input type="number" min={0} max={365} value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} />
            </label>
            <button type="button" className="btn btn-primary" disabled={form.name.trim().length < 2 || !form.ownerEmail.includes('@')} onClick={() => void create()}>
              Create restaurant
            </button>
          </div>
        </div>
      )}
    </main>
  );
};

export default PlatformTenantsPage;

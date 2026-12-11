import { useEffect, useState } from 'react';
import { PlatformRole, type PlanSummary } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { errorText, limit, money, toMinor, usePlatformMe } from './platform';
import { PageHeader } from '../UI/ui';
import '../Menu/Menu.scss';

interface Draft {
  code: string;
  name: string;
  monthly: string;
  yearly: string;
  maxBranches: string;
  maxTerminals: string;
  features: string;
  active: boolean;
  sortOrder: string;
}

const EMPTY: Draft = { code: '', name: '', monthly: '', yearly: '', maxBranches: '', maxTerminals: '', features: '', active: true, sortOrder: '40' };

const toDraft = (p: PlanSummary): Draft => ({
  code: p.code,
  name: p.name,
  monthly: String(p.monthlyPriceMinor / 100),
  yearly: String(p.yearlyPriceMinor / 100),
  maxBranches: p.maxBranches === null ? '' : String(p.maxBranches),
  maxTerminals: p.maxTerminals === null ? '' : String(p.maxTerminals),
  features: p.features.join('\n'),
  active: p.active,
  sortOrder: String(p.sortOrder),
});

/** Empty box = no limit. */
const toLimit = (s: string) => (s.trim() === '' ? null : Number(s));

/**
 * Platform > Plans: names, LKR prices and limits. A new price applies from the
 * next payment; changing limits never stops branches or tills already in use.
 */
export const PlatformPlansPage = () => {
  const me = usePlatformMe();
  const isSuper = me?.role === PlatformRole.SUPER;
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    dfApi<PlanSummary[]>('get', '/platform/plans')
      .then(setPlans)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tick]);

  const save = async () => {
    const monthly = toMinor(draft.monthly);
    const yearly = toMinor(draft.yearly);
    if (monthly === null || yearly === null) {
      setError('Type the monthly and yearly prices in rupees, e.g. 12900');
      return;
    }
    const body = {
      name: draft.name.trim(),
      monthlyPriceMinor: monthly,
      yearlyPriceMinor: yearly,
      maxBranches: toLimit(draft.maxBranches),
      maxTerminals: toLimit(draft.maxTerminals),
      features: draft.features.split('\n').map((f) => f.trim()).filter(Boolean),
      active: draft.active,
      sortOrder: Number(draft.sortOrder) || 0,
    };
    try {
      if (editing === 'new') await dfApi('post', '/platform/plans', null, { ...body, code: draft.code.trim().toUpperCase() });
      else await dfApi('patch', `/platform/plans/${editing}`, null, body);
      setEditing(null);
      setError(null);
      setTick((t) => t + 1);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const field = (key: keyof Draft, label: string, placeholder = '') => (
    <label>
      {label}
      <input value={String(draft[key])} placeholder={placeholder} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
    </label>
  );

  return (
    <main className="container menu-page">
      <PageHeader eyebrow="Balasuriya Group" title="Plans" description="The subscription plans restaurants can buy, with prices and limits." />
      {error && (
        <div className="menu-error" role="alert">
          {error}
        </div>
      )}
      <div className="card">
        <h3>Plans</h3>
        <p>The prices first installed are placeholders. Set your real prices here before selling.</p>
        <table className="menu-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Monthly</th>
              <th>Yearly</th>
              <th>Branches</th>
              <th>Tills</th>
              <th>Offered</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {plans.map((p) => (
              <tr key={p.id}>
                <td>{p.code}</td>
                <td>
                  {p.name}
                  <div className="muted">{p.features.join(' · ')}</div>
                </td>
                <td>{money(p.monthlyPriceMinor, p.currencyCode)}</td>
                <td>{money(p.yearlyPriceMinor, p.currencyCode)}</td>
                <td>{limit(p.maxBranches)}</td>
                <td>{limit(p.maxTerminals)}</td>
                <td>{p.active ? 'Yes' : 'No'}</td>
                <td>
                  {isSuper && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        setEditing(p.id);
                        setDraft(toDraft(p));
                      }}
                    >
                      Edit
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isSuper && editing === null && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditing('new');
              setDraft(EMPTY);
            }}
          >
            Add a plan
          </button>
        )}
      </div>

      {isSuper && editing !== null && (
        <div className="card">
          <h3>{editing === 'new' ? 'New plan' : `Edit ${draft.code}`}</h3>
          <div className="menu-toolbar">
            {editing === 'new' && field('code', 'Code', 'PREMIUM')}
            {field('name', 'Name', 'Premium')}
            {field('monthly', 'Monthly price (LKR)', '12900')}
            {field('yearly', 'Yearly price (LKR)', '129000')}
            {field('maxBranches', 'Max branches (empty = no limit)')}
            {field('maxTerminals', 'Max tills (empty = no limit)')}
            {field('sortOrder', 'Order in lists')}
            <label>
              Offered to new customers
              <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
            </label>
          </div>
          <label>
            What is included (one per line, shown to customers)
            <textarea rows={4} value={draft.features} onChange={(e) => setDraft({ ...draft, features: e.target.value })} />
          </label>
          <p>
            <button type="button" className="btn btn-primary" disabled={draft.name.trim().length < 2} onClick={() => void save()}>
              Save plan
            </button>{' '}
            <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </p>
        </div>
      )}
    </main>
  );
};

export default PlatformPlansPage;

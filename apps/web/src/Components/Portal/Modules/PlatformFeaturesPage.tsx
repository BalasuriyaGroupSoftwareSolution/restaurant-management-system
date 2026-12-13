import { useCallback, useEffect, useMemo, useState } from 'react';
import { PlatformRole, type FeatureLimits, type PlanSummary } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { errorText, money, toMinor, usePlatformMe } from '../Platform/platform';
import { Badge, Drawer, ErrorBanner, Field, FieldRow, Loading, Notice, PageHeader, Panel, Tabs } from '../UI/ui';
import './Modules.scss';

interface Feature {
  key: string;
  name: string;
  description: string;
  category: string;
  addonAvailable: boolean;
  addonMonthlyMinor: number | string | null;
  trialDays: number;
  limitKeys: string[];
  active: boolean;
  sortOrder: number;
}

interface PlanFeatures {
  plan: { id: string; code: string; name: string };
  features: { key: string; limits: FeatureLimits }[];
}

interface Usage {
  period: string;
  usage: { tenantId: string; tenantName: string; featureKey: string; metric: string; amount: number }[];
  addons: { featureKey: string; status: string; restaurants: number }[];
}

type View = 'catalogue' | 'plans' | 'usage';

const minor = (v: number | string | null) => (v === null || v === '' ? null : Number(v));

/**
 * Platform > Modules (Balasuriya Group only): the module catalogue with add-on
 * prices, which plan includes which module, and monthly usage. Only super
 * admins can change anything; support admins can look.
 */
export function PlatformFeaturesPage() {
  const me = usePlatformMe();
  const isSuper = me?.role === PlatformRole.SUPER;
  const [view, setView] = useState<View>('catalogue');
  const [features, setFeatures] = useState<Feature[] | null>(null);
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [contents, setContents] = useState<Record<string, Map<string, FeatureLimits>>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Feature | null>(null);
  const [price, setPrice] = useState('');

  const reload = useCallback(() => {
    Promise.all([dfApi<Feature[]>('get', '/platform/features'), dfApi<PlanSummary[]>('get', '/platform/plans')])
      .then(async ([f, p]) => {
        setFeatures(f);
        setPlans(p);
        const lists = await Promise.all(p.map((plan) => dfApi<PlanFeatures>('get', `/platform/plans/${plan.id}/features`)));
        setContents(Object.fromEntries(lists.map((l) => [l.plan.id, new Map(l.features.map((x) => [x.key, x.limits]))])));
        setDirty(new Set());
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, []);
  useEffect(reload, [reload]);

  useEffect(() => {
    if (view !== 'usage' || usage) return;
    dfApi<Usage>('get', '/platform/feature-usage')
      .then(setUsage)
      .catch((e: unknown) => setError(errorText(e)));
  }, [view, usage]);

  const groups = useMemo(() => {
    const m = new Map<string, Feature[]>();
    for (const f of features ?? []) m.set(f.category, [...(m.get(f.category) ?? []), f]);
    return [...m.entries()];
  }, [features]);
  const names = useMemo(() => new Map((features ?? []).map((f) => [f.key, f.name])), [features]);

  const toggle = (planId: string, key: string) => {
    setContents((c) => {
      const next = new Map(c[planId]);
      if (next.has(key)) next.delete(key);
      else next.set(key, {});
      return { ...c, [planId]: next };
    });
    setDirty((d) => new Set(d).add(planId));
  };

  const savePlans = async () => {
    try {
      for (const planId of dirty) {
        const list = [...(contents[planId] ?? new Map<string, FeatureLimits>()).entries()].map(([key, limits]) => ({ key, limits }));
        await dfApi('put', `/platform/plans/${planId}/features`, null, { features: list });
      }
      setNotice('Plan contents saved. Restaurants on those plans see the change within a minute.');
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saveFeature = async () => {
    if (!editing) return;
    const priceMinor = price.trim() === '' ? null : toMinor(price);
    if (price.trim() !== '' && priceMinor === null) {
      setError('Type the monthly price in rupees, e.g. 2500, or leave it empty for price on request.');
      return;
    }
    try {
      await dfApi('patch', `/platform/features/${editing.key}`, null, {
        name: editing.name.trim(),
        description: editing.description,
        category: editing.category,
        addonAvailable: editing.addonAvailable,
        addonMonthlyMinor: priceMinor,
        trialDays: editing.trialDays,
        active: editing.active,
        sortOrder: editing.sortOrder,
      });
      setEditing(null);
      setNotice(`${editing.name} saved.`);
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <main className="container platform-features">
      <PageHeader eyebrow="Balasuriya Group" title="Modules" description="Every module restaurants can have, the add-on prices, and which plan includes what." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      <Tabs<View>
        value={view}
        onChange={setView}
        items={[
          { id: 'catalogue', label: 'Catalogue', count: features?.length },
          { id: 'plans', label: 'Plan contents' },
          { id: 'usage', label: 'Usage' },
        ]}
      />
      {features === null ? (
        <Loading />
      ) : view === 'catalogue' ? (
        groups.map(([category, list]) => (
          <Panel key={category} title={category} flush>
            <table className="ui-table feature-catalogue">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Key</th>
                  <th>Add-on</th>
                  <th>Price a month</th>
                  <th>Trial</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((f) => (
                  <tr key={f.key}>
                    <td>
                      {f.name} {!f.active && <Badge tone="neutral">Retired</Badge>}
                      <div className="muted">{f.description}</div>
                    </td>
                    <td>
                      <code>{f.key}</code>
                    </td>
                    <td>{f.addonAvailable ? 'Yes' : 'No'}</td>
                    <td>{f.addonAvailable ? (minor(f.addonMonthlyMinor) === null ? 'On request' : money(minor(f.addonMonthlyMinor))) : ''}</td>
                    <td>{f.trialDays > 0 ? `${f.trialDays} days` : ''}</td>
                    <td>
                      {isSuper && (
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => {
                            setEditing({ ...f });
                            const m = minor(f.addonMonthlyMinor);
                            setPrice(m === null ? '' : String(m / 100));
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
          </Panel>
        ))
      ) : view === 'plans' ? (
        <Panel
          title="Which plan includes which module"
          description="Tick a box to put a module in a plan. Limits already set on a plan are kept."
          actions={
            isSuper && (
              <button type="button" className="btn btn-primary" disabled={dirty.size === 0} onClick={() => void savePlans()}>
                Save changes
              </button>
            )
          }
          flush
        >
          <table className="ui-table feature-plan-grid">
            <thead>
              <tr>
                <th>Module</th>
                {plans.map((p) => (
                  <th key={p.id} className="center">
                    {p.name}
                    <div className="muted">{p.code}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {features.map((f) => (
                <tr key={f.key}>
                  <td>
                    {f.name}
                    <div className="muted">{f.category}</div>
                  </td>
                  {plans.map((p) => {
                    const limits = contents[p.id]?.get(f.key);
                    const shown = limits ? Object.entries(limits).map(([k, v]) => `${k}: ${v === null ? 'no limit' : v}`) : [];
                    return (
                      <td key={p.id} className="center">
                        <input type="checkbox" aria-label={`${f.name} in ${p.name}`} checked={limits !== undefined} disabled={!isSuper} onChange={() => toggle(p.id, f.key)} />
                        {shown.length > 0 && <div className="muted">{shown.join(', ')}</div>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : usage === null ? (
        <Loading />
      ) : (
        <>
          <Panel title="Add-ons by status" flush>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Status</th>
                  <th>Restaurants</th>
                </tr>
              </thead>
              <tbody>
                {usage.addons.map((a) => (
                  <tr key={`${a.featureKey}-${a.status}`}>
                    <td>{names.get(a.featureKey) ?? a.featureKey}</td>
                    <td>{a.status}</td>
                    <td>{a.restaurants}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <Panel title={`Usage in ${usage.period}`} description="Counted limits such as vouchers generated this month." flush>
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Restaurant</th>
                  <th>Module</th>
                  <th>Counted</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {usage.usage.map((u) => (
                  <tr key={`${u.tenantId}-${u.featureKey}-${u.metric}`}>
                    <td>{u.tenantName}</td>
                    <td>{names.get(u.featureKey) ?? u.featureKey}</td>
                    <td>{u.metric}</td>
                    <td>{u.amount.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </>
      )}
      <Drawer
        open={editing !== null}
        title={`Edit ${editing?.name ?? ''}`}
        description={editing ? <code>{editing.key}</code> : undefined}
        onClose={() => setEditing(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!editing || editing.name.trim().length < 2} onClick={() => void saveFeature()}>
              Save
            </button>
          </>
        }
      >
        {editing && (
          <>
            <Field label="Name">
              <input value={editing.name} maxLength={80} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <Field label="What it does (shown to restaurants)">
              <textarea rows={3} maxLength={500} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </Field>
            <FieldRow>
              <Field label="Group">
                <input value={editing.category} maxLength={40} onChange={(e) => setEditing({ ...editing, category: e.target.value })} />
              </Field>
              <Field label="Order in lists">
                <input type="number" value={editing.sortOrder} onChange={(e) => setEditing({ ...editing, sortOrder: Number(e.target.value) || 0 })} />
              </Field>
            </FieldRow>
            <Field label="Restaurants can ask for it as an add-on">
              <input type="checkbox" checked={editing.addonAvailable} onChange={(e) => setEditing({ ...editing, addonAvailable: e.target.checked })} />
            </Field>
            <FieldRow>
              <Field label="Price a month (LKR)" hint="Empty = price on request">
                <input value={price} placeholder="2500" onChange={(e) => setPrice(e.target.value)} />
              </Field>
              <Field label="Free trial (days)" hint="0 = no trial">
                <input type="number" min={0} max={365} value={editing.trialDays} onChange={(e) => setEditing({ ...editing, trialDays: Math.max(0, Math.min(365, Number(e.target.value) || 0)) })} />
              </Field>
            </FieldRow>
            <Field label="Offered" hint="A retired module is off for everyone, even on plans that include it.">
              <input type="checkbox" checked={editing.active} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} />
            </Field>
          </>
        )}
      </Drawer>
    </main>
  );
}

export default PlatformFeaturesPage;

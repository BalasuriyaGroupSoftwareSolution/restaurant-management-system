import { useCallback, useEffect, useState } from 'react';
import type { FeatureOffer } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { day, dayTime, errorText } from '../Platform/platform';
import './Modules.scss';

interface Detail {
  offers: FeatureOffer[];
  history: { id: string; featureKey: string | null; action: string; createdAt: string; detail: Record<string, unknown> }[];
}

const SOURCE: Record<string, string> = { PLAN: 'Plan', ADDON: 'Add-on', TRIAL: 'Trial', GRANT: 'Free grant', NO_SUBSCRIPTION: 'No subscription (all on)' };

/**
 * Platform > Restaurant > Modules: what this restaurant has and why, and
 * buttons to give a module free, start a trial, suspend or switch back on.
 * Super admins only can change (the API checks).
 */
export function TenantFeaturesPanel({ tenantId, canChange }: { tenantId: string; canChange: boolean }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const reload = useCallback(() => {
    dfApi<Detail>('get', `/platform/tenants/${tenantId}/features`)
      .then(setD)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId]);
  useEffect(reload, [reload]);

  const change = async (o: FeatureOffer, body: Record<string, unknown>, ask: string) => {
    const note = window.prompt(`${ask}\nNote (kept in the history):`, '');
    if (note === null) return;
    try {
      await dfApi('put', `/platform/tenants/${tenantId}/features/${o.key}`, null, { ...body, note: note.trim() || null });
      setError(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!d) return <div className="card">{error ? <div className="menu-error">{error}</div> : <p>Loading modules...</p>}</div>;
  const names = new Map(d.offers.map((o) => [o.key, o.name]));
  const shown = showAll ? d.offers : d.offers.filter((o) => o.tenantStatus !== null || o.entitlement.reason === 'SUSPENDED' || o.addonAvailable);

  return (
    <div className="card platform-features">
      <h3>Modules</h3>
      <p>
        {d.offers.filter((o) => o.entitlement.allowed).length} of {d.offers.length} modules on.{' '}
        <button type="button" className="btn btn-outline" onClick={() => setShowAll((s) => !s)}>
          {showAll ? 'Show add-ons only' : 'Show every module'}
        </button>
      </p>
      {error && <div className="menu-error">{error}</div>}
      <table className="menu-table">
        <thead>
          <tr>
            <th>Module</th>
            <th>On</th>
            <th>Why</th>
            <th>Add-on row</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {shown.map((o) => {
            const e = o.entitlement;
            const live = o.tenantStatus === 'ACTIVE';
            return (
              <tr key={o.key}>
                <td>
                  {o.name}
                  <div className="muted">{o.key}</div>
                </td>
                <td>{e.allowed ? 'Yes' : 'No'}</td>
                <td>
                  {e.allowed ? SOURCE[e.source ?? ''] ?? e.source : e.reason}
                  {e.endsAt && <div className="muted">to {day(e.endsAt)}</div>}
                </td>
                <td>{o.tenantStatus ?? ''}</td>
                <td>
                  {canChange && (
                    <>
                      {!e.allowed && o.tenantStatus !== 'SUSPENDED' && (
                        <>
                          <button type="button" className="btn btn-outline" onClick={() => void change(o, { status: 'ACTIVE', source: 'GRANT' }, `Give ${o.name} free, with no end date?`)}>
                            Give free
                          </button>{' '}
                          <button type="button" className="btn btn-outline" onClick={() => void change(o, { status: 'ACTIVE', trialDays: o.trialDays || 14 }, `Start a ${o.trialDays || 14}-day free trial of ${o.name}?`)}>
                            Trial
                          </button>{' '}
                        </>
                      )}
                      {(live || (e.allowed && e.source === 'PLAN')) && (
                        <button type="button" className="btn btn-outline" onClick={() => void change(o, { status: 'SUSPENDED' }, `Suspend ${o.name}? It stops even if the plan includes it.`)}>
                          Suspend
                        </button>
                      )}
                      {o.tenantStatus === 'SUSPENDED' && (
                        <button type="button" className="btn btn-outline" onClick={() => void change(o, { status: 'ACTIVE' }, `Switch ${o.name} back on?`)}>
                          Switch back on
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {d.history.length > 0 && (
        <>
          <h4>Module history</h4>
          <table className="menu-table">
            <tbody>
              {d.history.slice(0, 30).map((h) => (
                <tr key={h.id}>
                  <td>{dayTime(h.createdAt)}</td>
                  <td>{h.featureKey ? names.get(h.featureKey) ?? h.featureKey : ''}</td>
                  <td>{h.action}</td>
                  <td>{typeof h.detail.note === 'string' ? h.detail.note : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

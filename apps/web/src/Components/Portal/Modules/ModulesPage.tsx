import { useCallback, useEffect, useMemo, useState } from 'react';
import { Blocks, Check } from 'lucide-react';
import type { FeatureOffer } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useWorkspace } from '../Workspace/workspace-context';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, Loading, Notice, PageHeader, Panel, Tabs, type Tone } from '../UI/ui';
import { day, dayTime, errorText, money } from '../UI/format';
import { forgetFeatures } from './features';
import './Modules.scss';

interface FeatureRequestRow {
  id: string;
  featureKey: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  note: string | null;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

type View = 'all' | 'mine' | 'history';

/** What the restaurant sees on a module card, from the API's answer. */
function state(o: FeatureOffer): { label: string; tone: Tone } {
  const e = o.entitlement;
  if (e.allowed) {
    if (e.source === 'TRIAL') return { label: e.endsAt ? `Free trial to ${day(e.endsAt)}` : 'Free trial', tone: 'info' };
    if (e.source === 'ADDON') return { label: 'Add-on', tone: 'success' };
    if (e.source === 'GRANT') return { label: 'Included free', tone: 'success' };
    return { label: 'In your plan', tone: 'success' };
  }
  if (o.pendingRequestId) return { label: 'Asked for', tone: 'warning' };
  if (e.reason === 'SUSPENDED') return { label: 'Suspended', tone: 'danger' };
  if (e.reason === 'SUBSCRIPTION_INACTIVE') return { label: 'Subscription not active', tone: 'danger' };
  if (o.tenantStatus === 'EXPIRED') return { label: 'Ended', tone: 'neutral' };
  return { label: o.addonAvailable ? 'Available' : 'Higher plan', tone: 'neutral' };
}

const REQUEST_LABEL: Record<FeatureRequestRow['status'], { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for Balasuriya Group', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Not approved', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

/**
 * Modules & Add-ons: every module, whether the restaurant has it and why, and
 * a way to ask for the ones it does not have. Asking is not switching on:
 * Balasuriya Group approves, and the add-on goes on the next invoice.
 * Owners and admins only (the API refuses others).
 */
export function ModulesPage() {
  const { tenantId, role, currency } = useWorkspace();
  const canManage = role === 'OWNER' || role === 'ADMIN';
  const [offers, setOffers] = useState<FeatureOffer[] | null>(null);
  const [requests, setRequests] = useState<FeatureRequestRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<View>('all');
  const [asking, setAsking] = useState<FeatureOffer | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    if (!tenantId || !canManage) return;
    Promise.all([dfApi<FeatureOffer[]>('get', '/billing/features', tenantId), dfApi<FeatureRequestRow[]>('get', '/billing/feature-requests', tenantId)])
      .then(([o, r]) => {
        setOffers(o);
        setRequests(r);
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId, canManage]);
  useEffect(reload, [reload]);

  const names = useMemo(() => new Map((offers ?? []).map((o) => [o.key, o.name])), [offers]);
  const shown = useMemo(() => {
    const list = offers ?? [];
    return view === 'mine' ? list.filter((o) => o.entitlement.allowed && o.entitlement.source !== 'PLAN' && o.entitlement.source !== 'NO_SUBSCRIPTION') : list;
  }, [offers, view]);
  const groups = useMemo(() => {
    const m = new Map<string, FeatureOffer[]>();
    for (const o of shown) m.set(o.category, [...(m.get(o.category) ?? []), o]);
    return [...m.entries()];
  }, [shown]);

  const ask = async () => {
    if (!asking || !tenantId) return;
    setBusy(true);
    try {
      await dfApi('post', '/billing/feature-requests', tenantId, { featureKey: asking.key, note: note.trim() || null });
      setNotice(`Asked for ${asking.name}. Balasuriya Group will answer soon; nothing changes until they approve it.`);
      setAsking(null);
      setNote('');
      forgetFeatures();
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (requestId: string) => {
    if (!tenantId) return;
    try {
      await dfApi('post', `/billing/feature-requests/${requestId}/cancel`, tenantId);
      forgetFeatures();
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!canManage) {
    return (
      <main className="container">
        <PageHeader title="Modules & Add-ons" />
        <EmptyState icon={Blocks} title="Only the owner or an admin can see this page" text="Ask the restaurant owner to add a module." />
      </main>
    );
  }

  const onCount = (offers ?? []).filter((o) => o.entitlement.allowed).length;
  return (
    <main className="container modules-page">
      <PageHeader
        title="Modules & Add-ons"
        description="What your restaurant can use, and add-ons you can ask for. A request is not a purchase: Balasuriya Group confirms it and adds it to your next invoice."
      />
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
          { id: 'all', label: 'All modules', count: offers?.length },
          { id: 'mine', label: 'My add-ons and trials' },
          { id: 'history', label: 'Request history', count: requests.length },
        ]}
      />
      {offers === null ? (
        <Loading />
      ) : view === 'history' ? (
        <Panel flush>
          {requests.length === 0 ? (
            <EmptyState icon={Blocks} title="No requests yet" />
          ) : (
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Asked</th>
                  <th>Status</th>
                  <th>Answer</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {names.get(r.featureKey) ?? r.featureKey}
                      {r.note && <div className="muted">{r.note}</div>}
                    </td>
                    <td>{dayTime(r.createdAt)}</td>
                    <td>
                      <Badge tone={REQUEST_LABEL[r.status].tone}>{REQUEST_LABEL[r.status].label}</Badge>
                    </td>
                    <td>
                      {r.decisionNote ?? ''}
                      {r.decidedAt && <div className="muted">{dayTime(r.decidedAt)}</div>}
                    </td>
                    <td>
                      {r.status === 'PENDING' && (
                        <button type="button" className="btn btn-outline" onClick={() => void cancel(r.id)}>
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      ) : (
        <>
          <p className="muted">
            {onCount} of {offers.length} modules are on for your restaurant.
          </p>
          {groups.length === 0 && <EmptyState icon={Blocks} title="No add-ons or trials yet" text="Modules from your plan are listed under All modules." />}
          {groups.map(([category, list]) => (
            <Panel key={category} title={category}>
              <div className="module-grid">
                {list.map((o) => {
                  const s = state(o);
                  const canAsk = !o.entitlement.allowed && o.addonAvailable && !o.pendingRequestId && o.entitlement.reason !== 'SUSPENDED';
                  return (
                    <article key={o.key} className={`module-card${o.entitlement.allowed ? ' on' : ''}`} data-testid={`module-${o.key}`}>
                      <header>
                        <h3>
                          {o.entitlement.allowed && <Check size={16} />} {o.name}
                        </h3>
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </header>
                      <p>{o.description}</p>
                      <footer>
                        <span className="muted">
                          {!o.entitlement.allowed && o.addonAvailable && (o.addonMonthlyMinor ? `${money(o.addonMonthlyMinor, currency)} a month` : 'Price on request')}
                          {!o.entitlement.allowed && o.addonAvailable && o.trialDays > 0 && ` · ${o.trialDays}-day free trial possible`}
                        </span>
                        {canAsk && (
                          <button type="button" className="btn btn-primary" onClick={() => setAsking(o)}>
                            Ask for it
                          </button>
                        )}
                        {o.pendingRequestId && (
                          <button type="button" className="btn btn-outline" onClick={() => void cancel(o.pendingRequestId!)}>
                            Cancel request
                          </button>
                        )}
                      </footer>
                    </article>
                  );
                })}
              </div>
            </Panel>
          ))}
        </>
      )}
      <Drawer
        open={asking !== null}
        title={`Ask for ${asking?.name ?? ''}`}
        description={asking?.description}
        onClose={() => setAsking(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setAsking(null)}>
              Back
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void ask()}>
              Send request
            </button>
          </>
        }
      >
        <p>
          {asking?.addonMonthlyMinor ? `${money(asking.addonMonthlyMinor, currency)} a month, added to your next invoice.` : 'Balasuriya Group will tell you the price before switching it on.'}
          {asking && asking.trialDays > 0 && ` You can ask to try it free for ${asking.trialDays} days first.`}
        </p>
        <Field label="Note for Balasuriya Group (optional)" hint="For example: which branches, when you want to start, or that you want the free trial.">
          <textarea rows={4} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Drawer>
    </main>
  );
}

export default ModulesPage;

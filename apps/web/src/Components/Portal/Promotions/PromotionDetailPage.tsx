import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Archive, ArrowLeft, Check, Pause, Pencil, Play, Send, Square, X } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, DetailList, ErrorBanner, Loading, Notice, PageHeader, Panel } from '../UI/ui';
import { day, dayTime, money } from '../UI/format';
import { PreviewPanel } from './PreviewPanel';
import { CouponsPanel } from './CouponsPanel';
import { namesOf, useCatalog } from './catalog';
import { conditionTexts, inputOf, rewardText, STACKING_TEXT, STATE_TEXT, STATE_TONE, TYPE_LABEL, type PromotionDetail } from './promotions.types';
import '../Customers/Customers.scss';
import './Promotions.scss';

const ACTION_TEXT: Record<string, string> = {
  'promotion.created': 'Created',
  'promotion.updated': 'Changed',
  'promotion.submitted': 'Sent for approval',
  'promotion.approved': 'Approved and switched on',
  'promotion.rejected': 'Sent back to draft',
  'promotion.paused': 'Paused',
  'promotion.resumed': 'Switched back on',
  'promotion.ended': 'Ended',
  'promotion.archived': 'Archived',
};

/** One promotion: its rule, status, what it has given, its history, and the buttons for the next step. */
export const PromotionDetailPage = () => {
  const { id } = useParams();
  const location = useLocation();
  const { tenantId, currency } = useTenantBranch();
  const catalog = useCatalog(tenantId);
  const [p, setP] = useState<PromotionDetail | null>(null);
  const [canApprove, setCanApprove] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>((location.state as { saved?: boolean } | null)?.saved ? 'Saved as a draft. Send it for approval when it is ready.' : null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!tenantId || !id) return;
    void dfApi<PromotionDetail>('get', `/promotions/${id}`, tenantId)
      .then(setP)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    void dfApi<{ canApprove: boolean }>('get', '/promotions/access', tenantId).then((a) => setCanApprove(a.canApprove));
  }, [tenantId, id]);
  useEffect(load, [load]);

  if (!p || !catalog) return error ? <ErrorBanner error={error} /> : <Loading />;
  const names = namesOf(catalog, p.names);

  const step = async (path: string, message: string, body?: object) => {
    setBusy(true);
    try {
      await dfApi('post', `/promotions/${p.id}/${path}`, tenantId, body);
      setDone(message);
      setError(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const reject = () => {
    const reason = window.prompt('Why is it sent back? (the manager sees this)');
    if (reason?.trim()) void step('reject', 'Sent back to draft.', { reason: reason.trim() });
  };

  const s = p.status;
  const archived = !!p.archivedAt;
  return (
    <div className="ui-page">
      <PageHeader
        eyebrow={TYPE_LABEL[p.type]}
        title={p.name}
        description={p.description ?? undefined}
        actions={
          <>
            <Link to="/promotions/all" className="btn btn-outline">
              <ArrowLeft size={16} /> All promotions
            </Link>
            {!archived && s !== 'ENDED' && (
              <Link to={`/promotions/all/${p.id}/edit`} className="btn btn-outline">
                <Pencil size={16} /> Edit
              </Link>
            )}
          </>
        }
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {done && (
        <Notice tone="success" onClose={() => setDone(null)}>
          {done}
        </Notice>
      )}
      <div className="promo-layout">
        <div className="promo-main">
          <Panel
            title={
              <>
                <Badge tone={STATE_TONE[p.state]}>{STATE_TEXT[p.state]}</Badge> Version {p.version}
              </>
            }
            actions={
              !archived && (
                <div className="promo-actions">
                  {s === 'DRAFT' && (
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void step('submit', 'Sent for approval.')}>
                      <Send size={16} /> Send for approval
                    </button>
                  )}
                  {s === 'PENDING_APPROVAL' && canApprove && (
                    <>
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void step('approve', 'Approved. The tills get it at their next check (within a minute when online).')}>
                        <Check size={16} /> Approve and switch on
                      </button>
                      <button type="button" className="btn btn-outline" disabled={busy} onClick={reject}>
                        <X size={16} /> Send back
                      </button>
                    </>
                  )}
                  {s === 'PENDING_APPROVAL' && !canApprove && <span className="muted">Waiting for a manager who can approve promotions.</span>}
                  {s === 'ACTIVE' && (
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void step('pause', 'Paused. The tills stop using it at their next check.')}>
                      <Pause size={16} /> Pause
                    </button>
                  )}
                  {s === 'PAUSED' && canApprove && (
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void step('resume', 'Switched back on.')}>
                      <Play size={16} /> Switch back on
                    </button>
                  )}
                  {s !== 'ENDED' && (
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => window.confirm('End this promotion? It cannot be switched on again (you can copy it).') && void step('end', 'Ended.')}>
                      <Square size={16} /> End
                    </button>
                  )}
                  {(s === 'ENDED' || s === 'DRAFT' || s === 'PAUSED') && (
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void step('archive', 'Archived. It is kept for reports.')}>
                      <Archive size={16} /> Archive
                    </button>
                  )}
                </div>
              )
            }
          >
            <p className="promo-rule">{rewardText(p.reward, names, currency)}</p>
            <ul className="promo-conditions">
              {conditionTexts(p, names, currency).map((t) => (
                <li key={t}>{t}</li>
              ))}
              {conditionTexts(p, names, currency).length === 0 && <li>Every day, every branch, every customer</li>}
            </ul>
            <DetailList
              items={[
                { label: 'With other promotions', value: STACKING_TEXT[p.stacking] },
                { label: 'Priority', value: p.priority },
                { label: 'Used', value: `${p.usage.redemptions} orders` },
                { label: 'Discount given', value: money(p.usage.discountMinor, currency) },
                { label: 'Approved', value: p.approvedAt ? dayTime(p.approvedAt) : 'Not yet' },
                { label: 'Created', value: day(p.createdAt) },
              ]}
            />
          </Panel>
          {p.uniqueCoupons && <CouponsPanel tenantId={tenantId!} promotionId={p.id} currency={currency} canEdit={!archived && s !== 'ENDED'} endsOn={p.endsOn} />}
          <Panel title="History" description="Every change and approval, newest first.">
            <ul className="promo-history">
              {p.history.map((h, i) => (
                <li key={i}>
                  <span className="strong">{ACTION_TEXT[h.action] ?? h.action}</span>
                  {typeof h.detail?.version === 'number' && <span className="muted"> · version {h.detail.version}</span>}
                  {typeof h.detail?.reason === 'string' && <span> · “{h.detail.reason}”</span>}
                  {Array.isArray(h.detail?.fields) && <span className="muted"> · {(h.detail.fields as string[]).join(', ')}</span>}
                  <span className="muted promo-when">{dayTime(h.at)}</span>
                </li>
              ))}
            </ul>
            {p.revisions.length > 0 && <p className="muted small">Approved versions kept for checking orders: {p.revisions.map((r) => `v${r.version}`).join(', ')}</p>}
          </Panel>
        </div>
        <div className="promo-side">
          <PreviewPanel tenantId={tenantId!} promotion={inputOf(p)} promotionId={p.id} catalog={catalog} currency={currency} />
        </div>
      </div>
    </div>
  );
};

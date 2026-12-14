import { useCallback, useEffect, useState } from 'react';
import { Copy, MessageSquareHeart, Phone } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { WEBSITE_URL } from '../../../constants';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { dayKey } from '../BackOffice/reports.types';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, RowMenu, ShareBar, StatCard, StatGrid, Tabs, Toolbar } from '../UI/ui';
import { FeatureGate } from '../Modules/FeatureGate';
import './Insight.scss';

type Status = 'NEW' | 'IN_PROGRESS' | 'RESOLVED';
interface Item {
  id: string;
  rating: number;
  topic: string | null;
  comment: string | null;
  guestName: string | null;
  guestPhone: string | null;
  mayContact: boolean;
  receiptNo: string | null;
  status: Status;
  followUp: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}
interface FeedbackList {
  formPath: string;
  count: number;
  averageRating: number | null;
  openComplaints: number;
  byRating: { rating: number; count: number }[];
  byTopic: { topic: string; count: number; averageRating: number }[];
  items: Item[];
}
type Days = '7' | '30' | '90';
type Show = 'all' | 'complaints' | 'open';
const TOPIC: Record<string, string> = { FOOD: 'Food', SERVICE: 'Service', SPEED: 'Waiting time', CLEANLINESS: 'Cleanliness', VALUE: 'Value for money', OTHER: 'Other' };
const STATUS: Record<Status, { label: string; tone: 'warning' | 'info' | 'success' }> = { NEW: { label: 'New', tone: 'warning' }, IN_PROGRESS: { label: 'Looking into it', tone: 'info' }, RESOLVED: { label: 'Resolved', tone: 'success' } };
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

function FeedbackPanel({ tenantId, branchId, onError }: { tenantId: string; branchId: string; onError: (e: string) => void }) {
  const [days, setDays] = useState<Days>('30');
  const [show, setShow] = useState<Show>('all');
  const [data, setData] = useState<FeedbackList | null>(null);
  const [copied, setCopied] = useState(false);
  const load = useCallback(() => {
    dfApi<FeedbackList>('get', `/branches/${branchId}/feedback?from=${dayKey(Number(days) - 1)}&to=${dayKey()}`, tenantId)
      .then(setData)
      .catch((e: unknown) => onError(errText(e)));
  }, [tenantId, branchId, days, onError]);
  useEffect(load, [load]);

  const update = async (f: Item, status: Status) => {
    let followUp: string | null = null;
    if (status === 'RESOLVED') {
      followUp = window.prompt('What was done? For example: called the guest and refunded the drink', f.followUp ?? '');
      if (!followUp?.trim()) return;
    }
    try {
      await dfApi('patch', `/feedback/${f.id}`, tenantId, { status, followUp });
      load();
    } catch (e) {
      onError(errText(e));
    }
  };
  const link = data ? `${WEBSITE_URL.replace(/\/$/, '')}/${data.formPath}` : null;
  const items = (data?.items ?? []).filter((i) => (show === 'complaints' ? i.rating <= 2 : show === 'open' ? i.status !== 'RESOLVED' : true));
  const maxRating = Math.max(1, ...(data?.byRating ?? []).map((r) => r.count));
  return (
    <>
      <Toolbar>
        <Tabs<Days>
          items={[
            { id: '7', label: '7 days' },
            { id: '30', label: '30 days' },
            { id: '90', label: '90 days' },
          ]}
          value={days}
          onChange={setDays}
        />
        {link && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() =>
              void navigator.clipboard.writeText(link).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              })
            }
          >
            <Copy size={14} /> {copied ? 'Copied' : 'Copy guest link'}
          </button>
        )}
      </Toolbar>
      <StatGrid>
        <StatCard label="Average rating" value={data?.averageRating === null || !data ? '–' : `${data.averageRating} / 5`} hint={`${data?.count ?? 0} replies`} />
        <StatCard label="Complaints to follow up" value={String(data?.openComplaints ?? 0)} hint="1 or 2 stars, not resolved" tone={data?.openComplaints ? 'danger' : undefined} />
        <StatCard label="Lowest topic" value={data?.byTopic.length ? TOPIC[[...data.byTopic].sort((a, b) => a.averageRating - b.averageRating)[0]!.topic] : '–'} hint="The topic with the lowest average" />
      </StatGrid>
      <div className="insight-two">
        <Panel title="Ratings" flush>
          <table className="ui-table">
            <tbody>
              {[...(data?.byRating ?? [])].reverse().map((r) => (
                <tr key={r.rating}>
                  <td className="feedback-stars">{stars(r.rating)}</td>
                  <td style={{ width: '55%' }}>
                    <ShareBar value={r.count} max={maxRating} />
                  </td>
                  <td className="num">{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="By topic" flush>
          {data && data.byTopic.length === 0 ? (
            <EmptyState title="No feedback yet" />
          ) : (
            <table className="ui-table">
              <tbody>
                {data?.byTopic.map((t) => (
                  <tr key={t.topic}>
                    <td>{TOPIC[t.topic] ?? t.topic}</td>
                    <td className="num">{t.count}</td>
                    <td className="num">{t.averageRating} ★</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
      <Panel
        title="Feedback"
        description="Guests reach the form from the QR code on their receipt or the guest link. A rating of 1 or 2 is a complaint: call back if they asked, then resolve it with what was done."
        actions={
          <Tabs<Show>
            items={[
              { id: 'all', label: 'All' },
              { id: 'complaints', label: 'Complaints' },
              { id: 'open', label: 'Not resolved' },
            ]}
            value={show}
            onChange={setShow}
          />
        }
        flush
      >
        {data && items.length === 0 ? (
          <EmptyState icon={MessageSquareHeart} title="Nothing here" />
        ) : (
          <table className="ui-table" data-testid="feedback-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Rating</th>
                <th>What they said</th>
                <th>Guest</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((f) => (
                <tr key={f.id}>
                  <td className="muted">
                    {new Date(f.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    {f.receiptNo && <div>{f.receiptNo}</div>}
                  </td>
                  <td className="feedback-stars">{stars(f.rating)}</td>
                  <td>
                    {f.topic && <Badge>{TOPIC[f.topic] ?? f.topic}</Badge>} {f.comment ?? <span className="muted">No comment</span>}
                    {f.followUp && <div className="muted">Done: {f.followUp}</div>}
                  </td>
                  <td>
                    {f.guestName ?? <span className="muted">Anonymous</span>}
                    {f.guestPhone && (
                      <div>
                        <a href={`tel:${f.guestPhone}`}>
                          <Phone size={12} /> {f.guestPhone}
                        </a>
                      </div>
                    )}
                  </td>
                  <td>
                    <Badge tone={STATUS[f.status].tone}>{STATUS[f.status].label}</Badge>
                    {f.resolvedBy && <div className="muted">{f.resolvedBy}</div>}
                  </td>
                  <td className="num">
                    <RowMenu
                      items={[
                        ...(f.status === 'NEW' ? [{ label: 'Looking into it', onClick: () => void update(f, 'IN_PROGRESS') }] : []),
                        ...(f.status !== 'RESOLVED' ? [{ label: 'Resolve…', onClick: () => void update(f, 'RESOLVED') }] : [{ label: 'Open again', onClick: () => void update(f, 'IN_PROGRESS') }]),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

/** Guest feedback and complaints (Phase 6). */
export const FeedbackPage = () => {
  const { tenantId, branchId } = useTenantBranch();
  const [error, setError] = useState<string | null>(null);
  const onError = useCallback((e: string) => setError(e), []);
  return (
    <div className="ui-page">
      <PageHeader title="Guest feedback" description="What guests thought of their visit, and the complaints to follow up." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {tenantId && (
        <FeatureGate feature="feedback.basic" name="Feedback">
          {branchId ? <FeedbackPanel tenantId={tenantId} branchId={branchId} onError={onError} /> : <EmptyState icon={MessageSquareHeart} title="Choose a branch" text="Feedback belongs to a branch: pick one in the top bar." />}
        </FeatureGate>
      )}
    </div>
  );
};

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Lightbulb, RefreshCw, X } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, Loading, Notice, PageHeader, Panel, Tabs, type Tone } from '../UI/ui';
import { day, money } from '../UI/format';
import '../Customers/Customers.scss';

interface Recommendation {
  id: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  kind: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  reason: string;
  offer: string;
  startsOn: string;
  endsOn: string;
  proposal: { reward: { percentBp?: number } };
  estimatedCostMinor: number;
  promotionId: string | null;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
}

type Status = Recommendation['status'];
const KIND: Record<string, string> = { FAVOURITE_ITEM: 'Favourite item', WIN_BACK: 'Win back', BIRTHDAY: 'Birthday' };
const TONE: Record<Status, Tone> = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'neutral', EXPIRED: 'neutral' };

/** Personal offer suggestions: nothing reaches a till until a manager approves it here. */
export const RecommendationsPage = () => {
  const { tenantId, currency } = useTenantBranch();
  const [status, setStatus] = useState<Status>('PENDING');
  const [rows, setRows] = useState<Recommendation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deciding, setDeciding] = useState<{ r: Recommendation; approve: boolean } | null>(null);
  const [percent, setPercent] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(() => {
    if (!tenantId) return;
    dfApi<Recommendation[]>('get', `/customer-recommendations?status=${status}`, tenantId)
      .then((r) => {
        setRows(r);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [tenantId, status]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<unknown>, message: (r: unknown) => string) => {
    setBusy(true);
    try {
      const r = await fn();
      setDone(message(r));
      setDeciding(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const open = (r: Recommendation, approve: boolean) => {
    setDeciding({ r, approve });
    setPercent(String((r.proposal.reward.percentBp ?? 0) / 100));
    setNote('');
  };

  const decide = () => {
    if (!deciding || !tenantId) return;
    const { r, approve } = deciding;
    if (approve) {
      const bp = Math.round(Number(percent) * 100);
      const changed = bp !== r.proposal.reward.percentBp;
      void run(() => dfApi('post', `/customer-recommendations/${r.id}/approve`, tenantId, { ...(changed ? { percentBp: bp } : {}), note: note || undefined }), () => `Approved. The offer for ${r.customerName} is now on the tills.`);
    } else {
      void run(() => dfApi('post', `/customer-recommendations/${r.id}/reject`, tenantId, { note: note || undefined }), () => `Rejected. Not suggested again for 30 days.`);
    }
  };

  return (
    <div className="ui-page">
      <PageHeader
        title="Offer suggestions"
        description="Personal offers suggested from each customer's paid orders, with the reason. Nothing reaches a till until a manager approves it. The cost is an estimate of the discount on the customer's usual order."
        actions={
          <button type="button" className="btn btn-outline" disabled={!tenantId || busy} onClick={() => void run(() => dfApi<{ created: number }>('post', '/customer-recommendations/generate', tenantId!), (r) => `${(r as { created: number }).created} new suggestion(s).`)}>
            <RefreshCw size={18} />
            Look for suggestions now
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
        <Tabs<Status>
          items={[
            { id: 'PENDING', label: 'Waiting' },
            { id: 'APPROVED', label: 'Approved' },
            { id: 'REJECTED', label: 'Rejected' },
            { id: 'EXPIRED', label: 'Expired' },
          ]}
          value={status}
          onChange={(s) => {
            setRows(null);
            setStatus(s);
          }}
        />
        {!rows ? (
          <Loading />
        ) : rows.length === 0 ? (
          <EmptyState icon={Lightbulb} title={status === 'PENDING' ? 'No suggestions waiting' : 'Nothing here'} text={status === 'PENDING' ? 'Suggestions are made every night for customers with at least 3 paid orders (2 for birthdays).' : undefined} />
        ) : (
          <table className="ui-table" data-testid="recommendation-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Why</th>
                <th>Offer</th>
                <th className="num">Est. cost</th>
                <th>{status === 'PENDING' ? 'Suggested' : 'Decided'}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={`/customers/all/${r.customerId}`} className="strong">
                      {r.customerName}
                    </Link>
                    <div className="cust-sub">{r.customerCode}</div>
                  </td>
                  <td>
                    <Badge tone="gold">{KIND[r.kind] ?? r.kind}</Badge>
                    <div>{r.reason}</div>
                  </td>
                  <td>
                    {r.offer}
                    <div className="cust-sub">
                      {day(r.startsOn)} to {day(r.endsOn)}
                    </div>
                  </td>
                  <td className="num">{money(r.estimatedCostMinor, currency)}</td>
                  <td>
                    {day(r.decidedAt ?? r.createdAt)}
                    {r.decisionNote && <div className="cust-sub">{r.decisionNote}</div>}
                  </td>
                  <td className="num">
                    {r.status === 'PENDING' ? (
                      <span className="cust-chips">
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => open(r, true)}>
                          <Check size={16} />
                          Approve
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => open(r, false)}>
                          <X size={16} />
                          Reject
                        </button>
                      </span>
                    ) : r.promotionId ? (
                      <Link to={`/promotions/all/${r.promotionId}`}>Open promotion</Link>
                    ) : (
                      <Badge tone={TONE[r.status]}>{r.status.toLowerCase()}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Drawer
        open={!!deciding}
        title={deciding?.approve ? `Approve offer for ${deciding.r.customerName}` : `Reject offer for ${deciding?.r.customerName ?? ''}`}
        description={deciding?.approve ? 'This switches on a promotion for this one customer. It is applied on the till by itself when the customer is on the order.' : 'The same kind of offer is not suggested again for this customer for 30 days.'}
        onClose={() => setDeciding(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setDeciding(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || (deciding?.approve && !(Number(percent) >= 1 && Number(percent) <= 50))} onClick={decide}>
              {deciding?.approve ? 'Approve and switch on' : 'Reject'}
            </button>
          </>
        }
      >
        {deciding && (
          <>
            <p>
              <strong>{deciding.r.reason}.</strong> {deciding.r.offer}, {day(deciding.r.startsOn)} to {day(deciding.r.endsOn)}.
            </p>
            {deciding.approve && (
              <Field label="Discount (%)" hint="Between 1% and 50%.">
                <input aria-label="Discount percent" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
              </Field>
            )}
            <Field label="Note (optional)">
              <input aria-label="Decision note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </>
        )}
      </Drawer>
    </div>
  );
};

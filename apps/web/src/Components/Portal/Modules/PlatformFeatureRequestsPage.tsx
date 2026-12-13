import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { PlatformRole } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { dayTime, errorText, toMinor, usePlatformMe } from '../Platform/platform';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, FieldRow, Loading, Notice, PageHeader, Panel, Tabs, type Tone } from '../UI/ui';
import './Modules.scss';

type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

interface RequestRow {
  id: string;
  tenantId: string;
  tenantName: string;
  featureKey: string;
  featureName: string | null;
  status: Status;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
}

const TONE: Record<Status, Tone> = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger', CANCELLED: 'neutral' };

/**
 * Platform > Add-on requests: restaurants' asks for modules. Approving
 * switches the add-on on (or starts a free trial); rejecting tells the owner
 * why. Only super admins decide; support admins can see the queue.
 */
export function PlatformFeatureRequestsPage() {
  const me = usePlatformMe();
  const isSuper = me?.role === PlatformRole.SUPER;
  const [status, setStatus] = useState<Status>('PENDING');
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<{ row: RequestRow; approve: boolean } | null>(null);
  const [trial, setTrial] = useState('');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');

  const reload = useCallback(() => {
    dfApi<RequestRow[]>('get', `/platform/feature-requests?status=${status}`)
      .then(setRows)
      .catch((e: unknown) => setError(errorText(e)));
  }, [status]);
  useEffect(reload, [reload]);

  const open = (row: RequestRow, approve: boolean) => {
    setDeciding({ row, approve });
    setTrial('');
    setPrice('');
    setNote('');
  };

  const decide = async () => {
    if (!deciding) return;
    const body: Record<string, unknown> = { approve: deciding.approve, note: note.trim() || null };
    if (deciding.approve) {
      if (trial.trim()) {
        const days = Number(trial);
        if (!Number.isInteger(days) || days < 1 || days > 365) {
          setError('A trial is 1 to 365 days, or leave it empty to switch the add-on on for good.');
          return;
        }
        body.trialDays = days;
      }
      if (price.trim()) {
        const p = toMinor(price);
        if (p === null) {
          setError('Type the monthly price in rupees, e.g. 2500.');
          return;
        }
        body.priceMinor = p;
      }
    }
    try {
      await dfApi('post', `/platform/feature-requests/${deciding.row.id}/decide`, null, body);
      setNotice(`${deciding.row.featureName ?? deciding.row.featureKey} for ${deciding.row.tenantName}: ${deciding.approve ? (body.trialDays ? `free trial for ${String(body.trialDays)} days` : 'switched on') : 'not approved'}.`);
      setDeciding(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <main className="container platform-features">
      <PageHeader eyebrow="Balasuriya Group" title="Add-on requests" description="Modules restaurants have asked for. A request is not switched on until you approve it." />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      <Tabs<Status>
        value={status}
        onChange={(s) => {
          setRows(null);
          setStatus(s);
        }}
        items={[
          { id: 'PENDING', label: 'Waiting' },
          { id: 'APPROVED', label: 'Approved' },
          { id: 'REJECTED', label: 'Not approved' },
          { id: 'CANCELLED', label: 'Cancelled' },
        ]}
      />
      <Panel flush>
        {rows === null ? (
          <Loading />
        ) : rows.length === 0 ? (
          <EmptyState icon={Inbox} title="Nothing here" text={status === 'PENDING' ? 'No restaurant is waiting for an answer.' : undefined} />
        ) : (
          <table className="ui-table">
            <thead>
              <tr>
                <th>Restaurant</th>
                <th>Module</th>
                <th>Asked</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link to={`/platform/tenants/${r.tenantId}`}>{r.tenantName}</Link>
                  </td>
                  <td>
                    {r.featureName ?? r.featureKey}
                    {r.note && <div className="muted">“{r.note}”</div>}
                  </td>
                  <td>{dayTime(r.createdAt)}</td>
                  <td>
                    <Badge tone={TONE[r.status]}>{r.status}</Badge>
                    {r.decisionNote && <div className="muted">{r.decisionNote}</div>}
                  </td>
                  <td>
                    {isSuper && r.status === 'PENDING' && (
                      <>
                        <button type="button" className="btn btn-primary" onClick={() => open(r, true)}>
                          Approve
                        </button>{' '}
                        <button type="button" className="btn btn-outline" onClick={() => open(r, false)}>
                          Reject
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Drawer
        open={deciding !== null}
        title={deciding ? `${deciding.approve ? 'Approve' : 'Reject'} ${deciding.row.featureName ?? deciding.row.featureKey}` : ''}
        description={deciding?.row.tenantName}
        onClose={() => setDeciding(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setDeciding(null)}>
              Back
            </button>
            <button type="button" className={`btn ${deciding?.approve ? 'btn-primary' : 'btn-danger'}`} onClick={() => void decide()}>
              {deciding?.approve ? 'Approve and switch on' : 'Reject request'}
            </button>
          </>
        }
      >
        {deciding?.approve && (
          <FieldRow>
            <Field label="Free trial (days)" hint="Empty = on until cancelled">
              <input value={trial} placeholder="14" onChange={(e) => setTrial(e.target.value)} />
            </Field>
            <Field label="Price a month (LKR)" hint="Empty = the module's list price">
              <input value={price} placeholder="2500" onChange={(e) => setPrice(e.target.value)} />
            </Field>
          </FieldRow>
        )}
        <Field label={deciding?.approve ? 'Note for the restaurant (optional)' : 'Why (shown to the restaurant)'}>
          <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Drawer>
    </main>
  );
}

export default PlatformFeatureRequestsPage;

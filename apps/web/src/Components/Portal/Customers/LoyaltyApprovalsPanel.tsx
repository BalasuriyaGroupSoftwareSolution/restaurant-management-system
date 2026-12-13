import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dfApi } from '../../../API/dineflowApi';
import { useAuth } from '../../../Context/useAuth';
import { Panel } from '../UI/ui';
import { dayTime, errorText } from '../UI/format';

interface Adjustment {
  id: string;
  customerId: string;
  customerName: string;
  points: number;
  reasonCode: string | null;
  reason: string;
  requestedBy: string;
  requestedByName: string | null;
  createdAt: string;
}

const REASON: Record<string, string> = { GOODWILL: 'Goodwill', CORRECTION: 'Correction', COMPLAINT: 'Complaint', MIGRATION: 'Moved from old system', STAFF_ERROR: 'Staff error', OTHER: 'Other' };

/**
 * Large changes made by hand that wait for a second person (Loyalty points page).
 * Hidden when nothing is waiting. The API checks the loyalty.approve right and
 * refuses to let someone approve their own change.
 */
export function LoyaltyApprovalsPanel({ tenantId, onError }: { tenantId: string; onError: (e: string) => void }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<Adjustment[]>([]);

  const load = useCallback(() => {
    dfApi<Adjustment[]>('get', '/loyalty/adjustments', tenantId)
      .then(setRows)
      .catch((e: unknown) => onError(errorText(e)));
  }, [tenantId, onError]);
  useEffect(load, [load]);

  const decide = async (row: Adjustment, approve: boolean) => {
    const note = approve ? '' : window.prompt('Why not? (shown with the request)', '');
    if (note === null) return;
    try {
      await dfApi('post', `/loyalty/adjustments/${row.id}/decide`, tenantId, { approve, note: note || null });
      load();
    } catch (e) {
      onError(errorText(e));
    }
  };

  const cancel = async (row: Adjustment) => {
    try {
      await dfApi('post', `/loyalty/adjustments/${row.id}/cancel`, tenantId);
      load();
    } catch (e) {
      onError(errorText(e));
    }
  };

  if (rows.length === 0) return null;
  return (
    <Panel title={`Waiting for approval (${rows.length})`} description="Changes made by hand that are large enough to need a second person. The balance changes only when one is approved." flush>
      <table className="ui-table">
        <thead>
          <tr>
            <th>Customer</th>
            <th>Points</th>
            <th>Why</th>
            <th>Asked by</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <Link to={`/customers/all/${r.customerId}`}>{r.customerName}</Link>
              </td>
              <td>{r.points > 0 ? `+${r.points}` : r.points}</td>
              <td>
                {r.reasonCode ? `${REASON[r.reasonCode] ?? r.reasonCode}: ` : ''}
                {r.reason}
              </td>
              <td>
                {r.requestedByName ?? ''}
                <div className="muted">{dayTime(r.createdAt)}</div>
              </td>
              <td>
                {user?.id === r.requestedBy ? (
                  <button type="button" className="btn btn-outline" onClick={() => void cancel(r)}>
                    Cancel
                  </button>
                ) : (
                  <>
                    <button type="button" className="btn btn-primary" onClick={() => void decide(r, true)}>
                      Approve
                    </button>{' '}
                    <button type="button" className="btn btn-outline" onClick={() => void decide(r, false)}>
                      Reject
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

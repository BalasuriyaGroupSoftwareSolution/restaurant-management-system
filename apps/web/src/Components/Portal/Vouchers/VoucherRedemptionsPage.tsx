import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { FeatureKey } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useTenantBranch } from '../BackOffice/useTenantBranch';
import { FeatureGate } from '../Modules/FeatureGate';
import { Badge, Drawer, EmptyState, ErrorBanner, Field, Loading, Notice, PageHeader, Panel, Tabs } from '../UI/ui';
import { dayTime, errorText, money } from '../UI/format';
import { FLAG_TEXT, type Redemption } from './vouchers-api';
import './Vouchers.scss';
import '../Customers/Customers.scss';

const RESOLUTION_TEXT: Record<string, string> = {
  ABSORBED: 'The restaurant takes the loss',
  BILL_COMPANY: 'Bill the company (corporate vouchers)',
  STAFF_FOLLOW_UP: 'Staff to follow up with the customer',
};

/**
 * Voucher uses: every time a voucher paid for (part of) a bill. "Needs a
 * decision" lists uses the cloud flagged, mostly from tills that were offline
 * (two tills spent the same voucher, or it was used after it was cancelled).
 * The sale is never undone; a manager decides who carries the difference.
 */
export const VoucherRedemptionsPage = () => (
  <FeatureGate feature={FeatureKey.VOUCHER_BASIC} name="Vouchers">
    <Redemptions />
  </FeatureGate>
);

function Redemptions() {
  const { tenantId, currency } = useTenantBranch();
  const [tab, setTab] = useState<'FLAGGED' | 'ALL'>('FLAGGED');
  const [list, setList] = useState<{ total: number; items: Redemption[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resolving, setResolving] = useState<{ r: Redemption; resolution: string; note: string } | null>(null);

  const load = useCallback(() => {
    if (!tenantId) return;
    const q = new URLSearchParams({ limit: '200' });
    if (tab === 'FLAGGED') q.set('status', 'FLAGGED');
    dfApi<{ total: number; items: Redemption[] }>('get', `/vouchers/redemptions?${q}`, tenantId)
      .then(setList)
      .catch((e: unknown) => setError(errorText(e)));
  }, [tenantId, tab]);
  useEffect(load, [load]);

  const resolve = async () => {
    if (!resolving || !tenantId) return;
    try {
      await dfApi('post', `/vouchers/redemptions/${resolving.r.id}/resolve`, tenantId, { resolution: resolving.resolution, note: resolving.note });
      setResolving(null);
      setNotice('Decision saved.');
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="ui-page">
      <PageHeader
        title="Voucher uses"
        description="Each time a voucher paid on a till. Uses that need a decision came from offline tills: the bill was already paid, so nothing is undone. Decide who carries the difference."
      />
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && <Notice tone="success" onClose={() => setNotice(null)}>{notice}</Notice>}
      <Panel flush>
        <div className="ui-panel-body">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { id: 'FLAGGED', label: 'Needs a decision', count: tab === 'FLAGGED' ? list?.total : undefined },
              { id: 'ALL', label: 'All uses' },
            ]}
          />
        </div>
        {!list ? (
          <Loading />
        ) : list.items.length === 0 ? (
          <EmptyState icon={ShieldAlert} title={tab === 'FLAGGED' ? 'Nothing needs a decision' : 'No voucher uses yet'} />
        ) : (
          <table className="ui-table" data-testid="voucher-redemptions">
            <thead>
              <tr>
                <th>When</th>
                <th>Voucher</th>
                <th>Receipt</th>
                <th className="num">Taken</th>
                <th className="num">Covered</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.items.map((r) => (
                <tr key={r.id}>
                  <td>
                    {dayTime(r.redeemedAt)}
                    <div className="cust-sub">{r.mode === 'OFFLINE' ? 'Till was offline' : 'Checked online'}</div>
                  </td>
                  <td>
                    <span className="mono">{r.displayCode}</span>
                    <div className="cust-sub">{r.campaignName}</div>
                  </td>
                  <td>{r.receiptNo ?? '—'}</td>
                  <td className="num">{money(r.appliedMinor, currency)}</td>
                  <td className="num">
                    {money(r.coveredMinor, currency)}
                    {r.overdrawnMinor > 0 && <div className="cust-sub">{money(r.overdrawnMinor, currency)} not covered</div>}
                  </td>
                  <td>
                    <Badge tone={r.status === 'FLAGGED' ? (r.resolution ? 'info' : 'warning') : r.status === 'REVERSED' ? 'neutral' : 'success'}>{r.resolution ? 'decided' : r.status.toLowerCase()}</Badge>
                    {r.flagReason && <div className="cust-sub">{FLAG_TEXT[r.flagReason] ?? r.flagReason}</div>}
                    {r.overrideReason && <div className="cust-sub">Manager override: {r.overrideReason}</div>}
                    {r.resolution && <div className="cust-sub">{RESOLUTION_TEXT[r.resolution]}</div>}
                  </td>
                  <td>
                    {r.status === 'FLAGGED' && !r.resolution && (
                      <button type="button" className="btn btn-outline" onClick={() => setResolving({ r, resolution: 'ABSORBED', note: '' })}>
                        Decide
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Drawer
        open={resolving !== null}
        title="Who carries the difference?"
        description={resolving ? `${resolving.r.displayCode}: ${money(resolving.r.overdrawnMinor || resolving.r.appliedMinor, currency)}` : undefined}
        onClose={() => setResolving(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setResolving(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={!resolving || resolving.note.trim().length < 3} onClick={() => void resolve()}>
              Save decision
            </button>
          </>
        }
      >
        {resolving && (
          <>
            <Field label="Decision">
              <select aria-label="Decision" value={resolving.resolution} onChange={(e) => setResolving({ ...resolving, resolution: e.target.value })}>
                {Object.entries(RESOLUTION_TEXT).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Note" hint="Kept in the audit log.">
              <textarea rows={3} value={resolving.note} onChange={(e) => setResolving({ ...resolving, note: e.target.value })} />
            </Field>
          </>
        )}
      </Drawer>
    </div>
  );
}

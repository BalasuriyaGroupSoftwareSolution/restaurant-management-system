import { useCallback, useEffect, useState } from 'react';
import { Award } from 'lucide-react';
import { dfApi } from '../../../API/dineflowApi';
import { Badge, Drawer, ErrorBanner, Field, Notice, Panel } from '../UI/ui';
import { dayTime, money } from '../UI/format';
import { useHasFeature } from '../Modules/features';

interface Conversion {
  code: string;
  balanceMinor: number;
  points: number;
  pointsValueMinor: number;
  done: boolean;
}

interface Account {
  enabled: boolean;
  member: boolean;
  points: number;
  valueMinor: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  lifetimeExpired?: number;
  expiring?: { points: number; by: string } | null;
  tier: { key: string; name: string } | null;
  history: { id: string; at: string; kind: 'EARN' | 'REDEEM' | 'REVERSE' | 'ADJUST' | 'EXPIRE' | 'CONVERT'; points: number; balanceAfter: number; receiptNo: string | null; note: string | null }[];
}

const KIND: Record<Account['history'][number]['kind'], string> = { EARN: 'Earned', REDEEM: 'Used', REVERSE: 'Refund', ADJUST: 'Changed by hand', EXPIRE: 'Expired', CONVERT: 'From voucher' };

/** A customer's loyalty points on their profile: balance, tier, every change, and a manual change with a reason. */
export function LoyaltyCard({ tenantId, customerId, currency }: { tenantId: string; customerId: string; currency: string }) {
  const [a, setA] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [reasonCode, setReasonCode] = useState('GOODWILL');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const convertOn = useHasFeature('loyalty.voucher_conversion') === true;
  const [converting, setConverting] = useState(false);
  const [code, setCode] = useState('');
  const [check, setCheck] = useState<Conversion | null>(null);
  const [convertError, setConvertError] = useState<string | null>(null);

  const load = useCallback(() => {
    dfApi<Account>('get', `/customers/${customerId}/loyalty`, tenantId)
      .then(setA)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [tenantId, customerId]);
  useEffect(load, [load]);

  const adjust = async () => {
    setBusy(true);
    try {
      const next = await dfApi<Account & { pendingAdjustment?: { points: number } }>('post', `/customers/${customerId}/loyalty/adjust`, tenantId, { points: Number(points), reason, reasonCode });
      setA(next);
      setNotice(next.pendingAdjustment ? `This change of ${next.pendingAdjustment.points} points is waiting for a manager to approve it (Loyalty points page).` : null);
      setOpen(false);
      setPoints('');
      setReason('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  /** First shows what the voucher would give (dryRun), then does it on the second press. */
  const convert = async () => {
    setBusy(true);
    setConvertError(null);
    try {
      const r = await dfApi<Conversion>('post', `/customers/${customerId}/loyalty/convert-voucher`, tenantId, { code: code.trim(), dryRun: !check });
      if (!r.done) {
        setCheck(r);
        return;
      }
      setNotice(`Voucher ${r.code}: ${money(r.balanceMinor, currency)} became ${r.points.toLocaleString()} points.`);
      setConverting(false);
      setCode('');
      setCheck(null);
      load();
    } catch (e) {
      setConvertError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!a || (!a.enabled && !a.member)) return null;
  const n = Number(points);
  return (
    <Panel
      title={
        <>
          <Award size={16} /> Loyalty points {a.tier && <Badge tone="gold">{a.tier.name}</Badge>}
        </>
      }
      description={a.member ? `${a.points.toLocaleString()} points, worth ${money(a.valueMinor, currency)}. Earned ${a.lifetimeEarned.toLocaleString()}, used ${a.lifetimeRedeemed.toLocaleString()}${a.lifetimeExpired ? `, expired ${a.lifetimeExpired.toLocaleString()}` : ''} in all.${a.expiring?.points ? ` ${a.expiring.points.toLocaleString()} points expire by ${a.expiring.by}.` : ''}` : 'No points yet. Points start with the first paid order.'}
      actions={
        <>
          {convertOn && a.enabled && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setConverting(true)}>
              Voucher to points
            </button>
          )}
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(true)}>
            Change points
          </button>
        </>
      }
      flush
    >
      <ErrorBanner error={error} onClose={() => setError(null)} />
      {notice && (
        <Notice tone="info" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {a.history.length > 0 && (
        <table className="ui-table" data-testid="loyalty-history">
          <thead>
            <tr>
              <th>When</th>
              <th>What</th>
              <th className="num">Points</th>
              <th className="num">Balance</th>
            </tr>
          </thead>
          <tbody>
            {a.history.slice(0, 10).map((h) => (
              <tr key={h.id}>
                <td>{dayTime(h.at)}</td>
                <td>
                  {KIND[h.kind]}
                  {h.receiptNo && <span className="cust-sub"> · {h.receiptNo}</span>}
                  {h.note && <div className="cust-sub">{h.note}</div>}
                </td>
                <td className="num">{h.points > 0 ? `+${h.points}` : h.points}</td>
                <td className="num">{h.balanceAfter}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Drawer
        open={open}
        title="Change points by hand"
        description="Add points (e.g. 50) or take them away (e.g. -50). The reason is kept with the change and in the audit log. Large changes may wait for a manager to approve them."
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !Number.isInteger(n) || n === 0 || !reason.trim()} onClick={() => void adjust()}>
              Save
            </button>
          </>
        }
      >
        <Field label="Points">
          <input aria-label="Points to add or take away" inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value.replace(/[^\d-]/g, ''))} />
        </Field>
        <Field label="Why">
          <select aria-label="Reason type" value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
            <option value="GOODWILL">Goodwill</option>
            <option value="CORRECTION">Correction</option>
            <option value="COMPLAINT">Complaint</option>
            <option value="MIGRATION">Moved from old system</option>
            <option value="STAFF_ERROR">Staff error</option>
            <option value="OTHER">Other</option>
          </select>
        </Field>
        <Field label="Reason">
          <input aria-label="Reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Drawer>
      <Drawer
        open={converting}
        title="Turn a voucher into points"
        description="What is left on a gift voucher becomes points, at the rate in the loyalty settings. The whole balance is used and the voucher is closed. Company and staff vouchers cannot be turned into points."
        onClose={() => {
          setConverting(false);
          setCheck(null);
          setConvertError(null);
        }}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setConverting(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !code.trim()} onClick={() => void convert()}>
              {check ? `Give ${check.points.toLocaleString()} points` : 'Check voucher'}
            </button>
          </>
        }
      >
        <ErrorBanner error={convertError} onClose={() => setConvertError(null)} />
        <Field label="Voucher code">
          <input
            aria-label="Voucher code"
            maxLength={40}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setCheck(null);
            }}
          />
        </Field>
        {check && (
          <Notice tone="info">
            Voucher {check.code} has {money(check.balanceMinor, currency)} left. It becomes {check.points.toLocaleString()} points, worth {money(check.pointsValueMinor, currency)}.
          </Notice>
        )}
      </Drawer>
    </Panel>
  );
}

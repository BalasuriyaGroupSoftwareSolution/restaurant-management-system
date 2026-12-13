import { useEffect, useState } from 'react';
import { parseToMinor } from '@dineflow/tax-core';
import type { PayResult, StaffTile, VoucherCheckResult } from '../../shared/ipc-contract';
import type { PosOrder } from '../../shared/orders';

const btn = 'df-btn';

/**
 * Paying with a gift voucher. The cashier scans or types the code, sees what
 * the voucher can pay, and takes it. A restriction a manager may override
 * (minimum bill, start date, customer, items) asks for the manager's PIN and
 * a reason. Nothing here can create, edit or top up a voucher: that is done
 * in DineFlow Cloud.
 */
export function VoucherPayPanel({
  order,
  left,
  online,
  money,
  onDone,
}: {
  order: PosOrder;
  left: number;
  online: boolean;
  money: (n: number) => string;
  onDone: (result: Extract<PayResult, { ok: true }>) => void;
}) {
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState('');
  const [check, setCheck] = useState<VoucherCheckResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [override, setOverride] = useState(false);
  const [staff, setStaff] = useState<StaffTile[]>([]);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!override) return;
    let live = true;
    void window.dineflow.listStaff().then((s) => live && setStaff(s));
    return () => {
      live = false;
    };
  }, [override]);

  const runCheck = async () => {
    if (!code.trim()) return;
    setBusy(true);
    setMessage(null);
    const r = await window.dineflow.payments.checkVoucher(order.id, code);
    setBusy(false);
    setCheck(r);
    setOverride(false);
  };

  const take = async () => {
    let amountMinor: number | null = null;
    if (amount.trim()) {
      try {
        amountMinor = parseToMinor(amount, 2);
      } catch {
        setMessage('That is not an amount');
        return;
      }
    }
    setBusy(true);
    setMessage(null);
    const r = await window.dineflow.payments.payVoucher(order.id, {
      code,
      amountMinor,
      approval: override && staffId ? { staffId, pin } : null,
      overrideReason: override ? reason : null,
    });
    setBusy(false);
    if (r.ok) onDone(r);
    else {
      setMessage(r.message);
      if (r.needsApproval) setOverride(true);
    }
  };

  const ok = check?.ok ? check : null;
  const refused = check && !check.ok ? check : null;

  return (
    <>
      {!online && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Offline: only vouchers this till already knows can be taken, up to the restaurant&apos;s offline limit. Gift vouchers marked online-only need the internet.
        </p>
      )}
      <label className="df-label">
        Voucher code (scan or type)
        <input
          aria-label="Voucher code"
          autoFocus
          className="df-input uppercase tracking-wider"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setCheck(null);
          }}
          onKeyDown={(e) => {
            // Barcode scanners end with Enter.
            if (e.key === 'Enter') void runCheck();
          }}
        />
      </label>
      <button type="button" disabled={busy || !code.trim()} className={`${btn} df-btn-dark disabled:opacity-40`} onClick={() => void runCheck()}>
        Check voucher
      </button>

      {check?.voucher && (
        <div className="rounded-xl bg-gray-50 p-3 text-sm" data-testid="voucher-info">
          <p className="font-semibold">
            {check.voucher.campaignName} · {check.voucher.displayCode}
          </p>
          {check.voucher.balanceMinor !== null && <p>Balance: {money(check.voucher.balanceMinor)}</p>}
          {check.voucher.expiresOn && <p>Valid until {check.voucher.expiresOn}</p>}
          <p className="text-gray-500">{check.mode === 'ONLINE' ? 'Checked with DineFlow Cloud' : 'Checked offline on this till'}</p>
        </div>
      )}

      {ok && ok.kind === 'DISCOUNT' && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">This is a discount voucher. Close this window and add it as a coupon on the order.</p>
      )}

      {ok && ok.kind === 'STORED_VALUE' && (
        <>
          <p className="text-sm">
            This voucher can pay <strong data-testid="voucher-apply">{money(ok.applyMinor)}</strong> of the {money(left)} due.
            {ok.forfeitMinor > 0 && ` ${money(ok.forfeitMinor)} left on it will be lost (it can only be used once).`}
          </p>
          {ok.warnings.map((w) => (
            <p key={w} className="text-sm text-amber-800">
              {w}
            </p>
          ))}
          {ok.voucher?.partialUse && (
            <label className="df-label">
              Amount (leave empty for {money(ok.applyMinor)})
              <input aria-label="Voucher amount" inputMode="decimal" className="df-input" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
          )}
        </>
      )}

      {refused && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">
          {refused.message}
        </p>
      )}

      {refused?.overridable && !override && (
        <button type="button" className={`${btn} df-btn-light`} onClick={() => setOverride(true)}>
          Manager override
        </button>
      )}

      {override && (
        <div className="space-y-2 rounded-xl border p-3">
          <p className="text-sm font-semibold">A manager approves with their PIN</p>
          <div className="flex flex-wrap gap-2">
            {staff.map((s) => (
              <button key={s.id} type="button" className={`df-btn h-10 ${s.id === staffId ? 'df-btn-dark' : 'df-btn-light'}`} onClick={() => setStaffId(s.id)}>
                {s.displayName}
              </button>
            ))}
          </div>
          <input aria-label="Manager PIN" type="password" inputMode="numeric" className="df-input" value={pin} onChange={(e) => setPin(e.target.value)} />
          <input aria-label="Override reason" placeholder="Reason (for example: regular customer, bill short by a little)" className="df-input" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      )}

      {((ok && ok.kind === 'STORED_VALUE') || override) && (
        <button
          type="button"
          disabled={busy || (override && (!staffId || pin.length < 4 || reason.trim().length < 3))}
          className={`${btn} df-btn-primary disabled:opacity-40`}
          onClick={() => void take()}
        >
          Take voucher
        </button>
      )}

      {message && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {message}
        </p>
      )}
    </>
  );
}

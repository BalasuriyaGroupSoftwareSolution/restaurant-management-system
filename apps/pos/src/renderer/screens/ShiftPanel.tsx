import { useEffect, useState } from 'react';
import { formatMinor, parseToMinor } from '@dineflow/tax-core';
import type { PosShift } from '@dineflow/shared-types';
import type { Approval } from '../../shared/orders';

const btn = 'rounded-lg px-4 py-3 font-bold';

/** Open and close the till shift, cash in/out, and the X/Z report. */
export function ShiftPanel({ currency, onClose, onChanged }: { currency: string; onClose: () => void; onChanged: () => void }) {
  const [shift, setShift] = useState<PosShift | null | undefined>(undefined);
  const [closed, setClosed] = useState<PosShift | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [tick, setTick] = useState(0);
  const money = (n: number) => `${currency} ${formatMinor(n, 2)}`;

  useEffect(() => {
    let live = true;
    void window.dineflow.shifts.current().then((s) => live && setShift(s));
    return () => {
      live = false;
    };
  }, [tick]);

  const minor = (): number | null => {
    try {
      return parseToMinor(amount.trim() || '0', 2);
    } catch {
      setMessage('That is not an amount');
      return null;
    }
  };
  const done = (result: { ok: true; shift: PosShift } | { ok: false; message: string; needsApproval?: boolean }, after?: (s: PosShift) => void) => {
    if (result.ok) {
      setMessage(null);
      setAmount('');
      setNote('');
      after?.(result.shift);
      setTick((t) => t + 1);
      onChanged();
    } else setMessage(result.needsApproval ? `${result.message}. Enter a manager's staff id and PIN below.` : result.message);
  };

  const t = (closed ?? shift)?.totals;
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black/40" role="dialog" aria-label="Shift">
      <div className="flex max-h-[95vh] w-[34rem] flex-col gap-3 overflow-y-auto rounded-xl bg-white p-6">
        <h2 className="text-xl font-bold">{closed ? 'Shift closed' : shift ? 'Shift open' : 'No shift open'}</h2>
        {shift === null && !closed && (
          <>
            <label className="flex flex-col text-sm">
              Opening float (cash in the drawer now)
              <input aria-label="Opening float" inputMode="decimal" className="rounded border p-2 text-lg" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <button
              type="button"
              className={`${btn} bg-emerald-700 text-white`}
              onClick={() => {
                const n = minor();
                if (n !== null) void window.dineflow.shifts.open(n).then((r) => done(r));
              }}
            >
              Open shift
            </button>
          </>
        )}
        {t && (
          <dl className="grid grid-cols-2 gap-1" data-testid="shift-totals">
            <dt>Orders paid</dt>
            <dd className="text-right">{t.orders}</dd>
            <dt>Sales</dt>
            <dd className="text-right">{money(t.salesMinor)}</dd>
            <dt>Cash</dt>
            <dd className="text-right">{money(t.byMethod.CASH)}</dd>
            <dt>Card machine</dt>
            <dd className="text-right">{money(t.byMethod.CARD_TERMINAL)}</dd>
            <dt>Refunds</dt>
            <dd className="text-right">{money(t.refundsMinor)}</dd>
            <dt className="font-bold">Cash expected</dt>
            <dd className="text-right font-bold">{money(t.expectedCashMinor)}</dd>
            {closed && (
              <>
                <dt className="font-bold">Counted</dt>
                <dd className="text-right font-bold">{money(closed.countedCashMinor ?? 0)}</dd>
                <dt className="font-bold">Difference</dt>
                <dd className="text-right font-bold" data-testid="variance">
                  {money(closed.varianceMinor ?? 0)}
                </dd>
              </>
            )}
          </dl>
        )}
        {shift && !closed && (
          <>
            <label className="flex flex-col text-sm">
              Amount
              <input aria-label="Amount" inputMode="decimal" className="rounded border p-2 text-lg" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="flex flex-col text-sm">
              Reason or note
              <input aria-label="Shift note" className="rounded border p-2" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              {(['PAY_IN', 'PAY_OUT', 'NO_SALE'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  className={`${btn} bg-slate-100`}
                  onClick={() => {
                    const n = type === 'NO_SALE' ? 0 : minor();
                    if (n !== null) void window.dineflow.shifts.cash(type, n, note || (type === 'NO_SALE' ? 'No sale' : ''), approval ?? undefined).then((r) => done(r));
                  }}
                >
                  {type === 'PAY_IN' ? 'Cash in' : type === 'PAY_OUT' ? 'Cash out' : 'Open drawer'}
                </button>
              ))}
              <button type="button" className={`${btn} bg-slate-100`} onClick={() => void window.dineflow.shifts.print(shift.id).then((r) => setMessage(r.ok ? 'Report printed' : r.message))}>
                Print X report
              </button>
            </div>
            <button
              type="button"
              className={`${btn} bg-slate-900 text-white`}
              onClick={() => {
                const n = minor();
                if (n !== null) {
                  void window.dineflow.shifts.close(n, note || null).then((r) =>
                    done(r, (s) => {
                      setClosed(s);
                      void window.dineflow.shifts.print(s.id);
                    }),
                  );
                }
              }}
            >
              Close shift with this cash count
            </button>
            <details>
              <summary className="cursor-pointer text-sm">Manager approval</summary>
              <ApprovalFields onChange={setApproval} />
            </details>
          </>
        )}
        {message && (
          <p role="alert" className="rounded bg-amber-50 p-2 text-amber-900">
            {message}
          </p>
        )}
        <button type="button" className={`${btn} bg-slate-100`} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function ApprovalFields({ onChange }: { onChange: (a: Approval | null) => void }) {
  const [staffId, setStaffId] = useState('');
  const [pin, setPin] = useState('');
  const [staff, setStaff] = useState<{ id: string; displayName: string }[]>([]);
  useEffect(() => {
    let live = true;
    void window.dineflow.listStaff().then((s) => live && setStaff(s));
    return () => {
      live = false;
    };
  }, []);
  const update = (id: string, p: string) => {
    setStaffId(id);
    setPin(p);
    onChange(id && p.length >= 4 ? { staffId: id, pin: p } : null);
  };
  return (
    <div className="flex gap-2 pt-2">
      <select aria-label="Approver" className="rounded border p-2" value={staffId} onChange={(e) => update(e.target.value, pin)}>
        <option value="">Who approves?</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.displayName}
          </option>
        ))}
      </select>
      <input aria-label="Approver PIN" type="password" inputMode="numeric" className="w-28 rounded border p-2" value={pin} onChange={(e) => update(staffId, e.target.value)} />
    </div>
  );
}

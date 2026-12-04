import { useState } from 'react';
import { parseToMinor } from '@dineflow/tax-core';
import type { PayResult } from '../../shared/ipc-contract';
import type { PayInput, PosOrder } from '../../shared/orders';

const btn = 'rounded-lg px-4 py-3 font-bold';

function due(order: PosOrder): number {
  return order.totalMinor - order.payments.filter((p) => p.status === 'APPROVED').reduce((s, p) => s + p.amountMinor, 0);
}

/** Quick cash amounts: exact, then the next round notes above it. */
function quickCash(amount: number): number[] {
  const out = [amount];
  for (const note of [50000, 100000, 500000]) {
    const up = Math.ceil(amount / note) * note;
    if (up > amount && !out.includes(up)) out.push(up);
  }
  return out.slice(0, 4);
}

/**
 * Taking payment. Cash, the bank's own card machine (the cashier types the
 * approval code from its slip), or a connected card provider when online.
 */
export function PayDialog({
  order,
  online,
  cardProvider,
  money,
  onDone,
  onClose,
}: {
  order: PosOrder;
  online: boolean;
  cardProvider: boolean;
  money: (n: number) => string;
  onDone: (result: Extract<PayResult, { ok: true }>) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'CASH' | 'CARD_TERMINAL' | 'CARD_INTEGRATED'>('CASH');
  const [amount, setAmount] = useState('');
  const [code, setCode] = useState('');
  const [last4, setLast4] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const left = due(order);

  const submit = async (input: PayInput) => {
    setBusy(true);
    const result = await window.dineflow.payments.pay(order.id, input);
    setBusy(false);
    if (result.ok) onDone(result);
    else setMessage(result.message);
  };
  const parse = (text: string, fallback: number) => {
    if (!text.trim()) return fallback;
    try {
      return parseToMinor(text, 2);
    } catch {
      setMessage('That is not an amount');
      return null;
    }
  };

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black/40" role="dialog" aria-label="Payment">
      <div className="flex w-[32rem] flex-col gap-3 rounded-xl bg-white p-6">
        <h2 className="text-xl font-bold">
          {order.receiptNo}: to pay <span data-testid="due">{money(left)}</span>
        </h2>
        <div className="flex gap-2">
          {(
            [
              ['CASH', 'Cash'],
              ['CARD_TERMINAL', 'Card machine'],
              ...(cardProvider ? [['CARD_INTEGRATED', 'Card']] : []),
            ] as [typeof tab, string][]
          ).map(([k, label]) => (
            <button key={k} type="button" className={`${btn} ${tab === k ? 'bg-slate-900 text-white' : 'bg-slate-100'}`} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'CASH' && (
          <>
            <div className="flex flex-wrap gap-2">
              {quickCash(left).map((n) => (
                <button key={n} type="button" disabled={busy} className={`${btn} bg-emerald-700 text-white`} onClick={() => void submit({ method: 'CASH', tenderedMinor: n })}>
                  {money(n)}
                </button>
              ))}
            </div>
            <label className="flex flex-col text-sm">
              Cash received
              <input aria-label="Cash received" inputMode="decimal" className="rounded border p-2 text-lg" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <button
              type="button"
              disabled={busy}
              className={`${btn} bg-emerald-700 text-white`}
              onClick={() => {
                const n = parse(amount, left);
                if (n !== null) void submit({ method: 'CASH', tenderedMinor: n });
              }}
            >
              Take cash
            </button>
          </>
        )}

        {tab === 'CARD_TERMINAL' && (
          <>
            <p className="text-sm text-slate-600">Charge the card on the bank&apos;s machine first, then type the approval code from its slip.</p>
            <label className="flex flex-col text-sm">
              Amount (leave empty for {money(left)})
              <input aria-label="Card amount" inputMode="decimal" className="rounded border p-2" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="flex flex-col text-sm">
              Approval code
              <input aria-label="Approval code" className="rounded border p-2 uppercase" value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <label className="flex flex-col text-sm">
              Last 4 digits of the card (optional)
              <input aria-label="Card last 4" inputMode="numeric" maxLength={4} className="rounded border p-2" value={last4} onChange={(e) => setLast4(e.target.value)} />
            </label>
            <button
              type="button"
              disabled={busy}
              className={`${btn} bg-emerald-700 text-white`}
              onClick={() => {
                const n = parse(amount, left);
                if (n !== null) void submit({ method: 'CARD_TERMINAL', amountMinor: n, reference: code, cardLast4: last4 || null });
              }}
            >
              Record card payment
            </button>
          </>
        )}

        {tab === 'CARD_INTEGRATED' && (
          <>
            {!online && <p className="rounded bg-amber-50 p-2 text-amber-900">Card payments through DineFlow need the internet. Use the card machine or cash.</p>}
            <button type="button" disabled={busy || !online} className={`${btn} bg-emerald-700 text-white disabled:opacity-40`} onClick={() => void submit({ method: 'CARD_INTEGRATED', amountMinor: left })}>
              Charge {money(left)}
            </button>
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

import { useEffect, useState } from 'react';
import { parseToMinor } from '@dineflow/tax-core';
import type { PayResult } from '../../shared/ipc-contract';
import type { PayInput, PosOrder } from '../../shared/orders';
import { VoucherPayPanel } from './VoucherPayPanel';

const btn = 'df-btn';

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
  const [tab, setTab] = useState<'CASH' | 'CARD_TERMINAL' | 'CARD_INTEGRATED' | 'VOUCHER'>('CASH');
  const [vouchers, setVouchers] = useState(false);
  useEffect(() => {
    let live = true;
    // Shown only when the restaurant's plan has vouchers and this person may take them.
    void window.dineflow.payments.voucherStatus().then((s) => live && setVouchers(s.canRedeem));
    return () => {
      live = false;
    };
  }, []);
  const [amount, setAmount] = useState('');
  const [code, setCode] = useState('');
  const [last4, setLast4] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState(order);
  const left = due(current);

  const submit = async (input: PayInput) => {
    setBusy(true);
    const result = await window.dineflow.payments.pay(current.id, input);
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
    <div className="df-dialog-backdrop" role="dialog" aria-label="Payment">
      <div className="df-dialog w-[32rem]">
        <h2 className="text-xl font-bold">
          {current.receiptNo}: to pay <span data-testid="due">{money(left)}</span>
        </h2>
        <InvoiceRequestPanel order={current} onChange={setCurrent} />
        <div className="flex gap-2">
          {(
            [
              ['CASH', 'Cash'],
              ['CARD_TERMINAL', 'Card machine'],
              ...(cardProvider ? [['CARD_INTEGRATED', 'Card']] : []),
              ...(vouchers ? [['VOUCHER', 'Voucher']] : []),
            ] as [typeof tab, string][]
          ).map(([k, label]) => (
            <button key={k} type="button" className={`${btn} ${tab === k ? 'df-btn-dark' : 'df-btn-light'}`} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'CASH' && (
          <>
            <div className="flex flex-wrap gap-2">
              {quickCash(left).map((n) => (
                <button key={n} type="button" disabled={busy} className={`${btn} df-btn-primary`} onClick={() => void submit({ method: 'CASH', tenderedMinor: n })}>
                  {money(n)}
                </button>
              ))}
            </div>
            <label className="df-label">
              Cash received
              <input aria-label="Cash received" inputMode="decimal" className="df-input text-lg" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <button
              type="button"
              disabled={busy}
              className={`${btn} df-btn-primary`}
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
            <p className="text-sm text-gray-600">Charge the card on the bank&apos;s machine first, then type the approval code from its slip.</p>
            <label className="df-label">
              Amount (leave empty for {money(left)})
              <input aria-label="Card amount" inputMode="decimal" className="df-input" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="df-label">
              Approval code
              <input aria-label="Approval code" className="df-input uppercase" value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <label className="df-label">
              Last 4 digits of the card (optional)
              <input aria-label="Card last 4" inputMode="numeric" maxLength={4} className="df-input" value={last4} onChange={(e) => setLast4(e.target.value)} />
            </label>
            <button
              type="button"
              disabled={busy}
              className={`${btn} df-btn-primary`}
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
            {!online && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Card payments through DineFlow need the internet. Use the card machine or cash.</p>}
            <button type="button" disabled={busy || !online} className={`${btn} df-btn-primary disabled:opacity-40`} onClick={() => void submit({ method: 'CARD_INTEGRATED', amountMinor: left })}>
              Charge {money(left)}
            </button>
          </>
        )}

        {tab === 'VOUCHER' && <VoucherPayPanel order={current} left={left} online={online} money={money} onDone={onDone} />}

        {message && (
          <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            {message}
          </p>
        )}
        <button type="button" className={`${btn} df-btn-light`} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

/**
 * Stage 10: the customer wants a VAT tax invoice (or an invoice with their
 * name). The till only records the request; DineFlow Cloud issues the invoice
 * when the sale reaches it. Offline, the receipt says the invoice will follow.
 */
function InvoiceRequestPanel({ order, onChange }: { order: PosOrder; onChange: (o: PosOrder) => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'TAX_INVOICE' | 'COMMERCIAL_INVOICE'>('TAX_INVOICE');
  const [tin, setTin] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const r = order.invoiceRequest;

  const save = async (input: Parameters<typeof window.dineflow.payments.requestInvoice>[1]) => {
    const result = await window.dineflow.payments.requestInvoice(order.id, input);
    if (!result.ok) return setError(result.message);
    setError(null);
    setOpen(false);
    onChange(result.order);
  };

  if (r) {
    return (
      <div className="flex items-center justify-between rounded-xl bg-sky-50 p-3 text-sm text-sky-900" data-testid="invoice-request">
        <span>
          {r.kind === 'TAX_INVOICE' ? `Tax invoice for ${r.buyerName} (TIN ${r.buyerTin})` : `Invoice for ${r.buyerName}`}
        </span>
        <button type="button" className="underline" onClick={() => void save(null)}>
          Remove
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" className={`${btn} bg-sky-100 text-sky-900`} onClick={() => setOpen(true)}>
        Tax invoice
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-sky-200 p-3 text-sm" role="group" aria-label="Invoice request">
      <div className="flex gap-2">
        <button type="button" className={`${btn} ${kind === 'TAX_INVOICE' ? 'df-btn-dark' : 'df-btn-light'}`} onClick={() => setKind('TAX_INVOICE')}>
          VAT tax invoice
        </button>
        <button type="button" className={`${btn} ${kind === 'COMMERCIAL_INVOICE' ? 'df-btn-dark' : 'df-btn-light'}`} onClick={() => setKind('COMMERCIAL_INVOICE')}>
          Not VAT-registered
        </button>
      </div>
      {kind === 'TAX_INVOICE' && (
        <label className="df-label">
          Customer&apos;s TIN (9 digits)
          <input aria-label="Customer TIN" inputMode="numeric" className="df-input" value={tin} onChange={(e) => setTin(e.target.value)} />
        </label>
      )}
      <label className="df-label">
        Name on the invoice
        <input aria-label="Invoice name" className="df-input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="df-label">
        Address
        <input aria-label="Invoice address" className="df-input" value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <p className="text-gray-600">DineFlow Cloud issues the invoice. If this till is offline, the receipt says it will follow.</p>
      {error && (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className={`${btn} bg-sky-700 text-white hover:bg-sky-800`} onClick={() => void save({ kind, buyerTin: kind === 'TAX_INVOICE' ? tin : null, buyerName: name, buyerAddress: address })}>
          Save invoice details
        </button>
        <button type="button" className={`${btn} df-btn-light`} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

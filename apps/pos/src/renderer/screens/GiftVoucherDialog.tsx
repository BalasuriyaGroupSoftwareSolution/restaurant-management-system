import { useEffect, useState } from 'react';
import { formatMinor, parseToMinor } from '@dineflow/tax-core';
import type { Approval } from '../../shared/orders';
import type { GiftVoucherSaleStatus, LocalVoucherSale, SoldVoucher } from '../../shared/voucher-sales';
import { ApprovalFields } from './ShiftPanel';

const btn = 'df-btn';

/**
 * Sells a gift voucher for cash or card. Online only: DineFlow Cloud makes
 * the code. The money is owed to the customer until the voucher is used, so
 * it is not a sale; cash is counted in the shift's expected cash.
 */
export function GiftVoucherDialog({ currency, onClose, onChanged }: { currency: string; onClose: () => void; onChanged: () => void }) {
  const [status, setStatus] = useState<GiftVoucherSaleStatus | null>(null);
  const [sales, setSales] = useState<LocalVoucherSale[]>([]);
  const [campaignId, setCampaignId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'CASH' | 'CARD'>('CASH');
  const [issuedTo, setIssuedTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [sold, setSold] = useState<(SoldVoucher & { printed: boolean; printMessage: string | null }) | null>(null);
  const [voiding, setVoiding] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [approval, setApproval] = useState<Approval | null>(null);
  const [tick, setTick] = useState(0);
  const money = (n: number) => `${currency} ${formatMinor(n, 2)}`;

  useEffect(() => {
    let live = true;
    void Promise.all([window.dineflow.giftVouchers.status(), window.dineflow.giftVouchers.list()]).then(([s, l]) => {
      if (!live) return;
      setStatus(s);
      setSales(l);
      setPending(l.find((x) => x.status === 'PENDING')?.id ?? null);
    });
    return () => {
      live = false;
    };
  }, [tick]);

  const campaign = status?.campaigns.find((c) => c.id === campaignId) ?? null;
  const choose = (id: string) => {
    setCampaignId(id);
    const c = status?.campaigns.find((x) => x.id === id);
    setAmount(c?.faceValueMinor ? formatMinor(c.faceValueMinor, 2) : '');
  };

  const sell = async (retrySaleId?: string) => {
    let minor: number;
    try {
      minor = parseToMinor(amount.trim() || '0', 2);
    } catch {
      setMessage('That is not an amount');
      return;
    }
    if (!retrySaleId && (!campaign || minor <= 0)) {
      setMessage('Choose the voucher and enter its amount');
      return;
    }
    setBusy(true);
    setMessage(null);
    const r = await window.dineflow.giftVouchers.sell({ campaignId, amountMinor: minor, method, issuedTo: issuedTo.trim() || null, retrySaleId });
    setBusy(false);
    if (r.ok) {
      setSold(r);
      setPending(null);
      setIssuedTo('');
      onChanged();
    } else {
      setMessage(r.message);
      setPending(r.pendingSaleId);
    }
    setTick((t) => t + 1);
  };

  const abandon = async (saleId: string) => {
    const r = await window.dineflow.giftVouchers.abandon(saleId);
    setMessage(r.ok ? 'Sale cancelled. Give back any money taken. DineFlow Cloud is told at the next sync.' : r.message);
    setPending(null);
    setTick((t) => t + 1);
  };

  const takeBack = async (saleId: string) => {
    setBusy(true);
    const r = await window.dineflow.giftVouchers.void(saleId, reason, approval ?? undefined);
    setBusy(false);
    if (r.ok) {
      setMessage(`Taken back. Give the customer ${money(r.sale.amountMinor)} back${r.sale.method === 'CASH' ? ' from the drawer' : ' on the card machine'}.`);
      setVoiding(null);
      setReason('');
      onChanged();
    } else setMessage(r.needsApproval ? `${r.message}. Choose a manager and enter their PIN.` : r.message);
    setTick((t) => t + 1);
  };

  return (
    <div className="df-dialog-backdrop" role="dialog" aria-label="Gift vouchers">
      <div className="df-dialog w-[36rem]">
        <h2 className="text-xl font-bold">Sell a gift voucher</h2>
        {status && !status.enabled && <p className="text-sm">No gift vouchers are set up for selling on this till. A manager turns this on for a campaign in DineFlow Cloud (Vouchers).</p>}
        {status?.enabled && !status.canSell && <p className="text-sm">You do not have permission to sell gift vouchers.</p>}

        {sold && (
          <div className="rounded-xl bg-emerald-50 p-3" data-testid="voucher-sold">
            <p className="font-bold">
              Sold: {sold.voucher.campaignName}, {money(sold.voucher.amountMinor)}
            </p>
            <p className="font-mono text-2xl tracking-wider">{sold.voucher.displayCode}</p>
            <p className="text-sm">Valid until {sold.voucher.expiresOn ?? 'no end date'}.</p>
            <p className="text-sm">{sold.printed ? 'The voucher slip printed. Give it to the customer.' : `The slip did not print (${sold.printMessage ?? 'printer problem'}). Write the code down for the customer now: it is not shown again.`}</p>
          </div>
        )}

        {pending && (
          <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            <p>A sale was not confirmed by DineFlow Cloud. Don&apos;t hand over a voucher yet.</p>
            <div className="flex gap-2 pt-2">
              <button type="button" className={`${btn} df-btn-primary`} disabled={busy} onClick={() => void sell(pending)}>
                Try again
              </button>
              <button type="button" className={`${btn} df-btn-light`} disabled={busy} onClick={() => void abandon(pending)}>
                Cancel this sale
              </button>
            </div>
          </div>
        )}

        {status?.canSell && !pending && (
          <>
            <label className="df-label">
              Voucher
              <select aria-label="Gift voucher" className="df-input" value={campaignId} onChange={(e) => choose(e.target.value)}>
                <option value="">Choose</option>
                {status.campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.faceValueMinor ? ` (${money(c.faceValueMinor)})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="df-label">
              Amount
              <input aria-label="Voucher amount" inputMode="decimal" className="df-input text-lg" value={amount} disabled={!!campaign?.faceValueMinor} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="df-label">
              For (optional)
              <input aria-label="Voucher for" className="df-input" value={issuedTo} maxLength={120} onChange={(e) => setIssuedTo(e.target.value)} />
            </label>
            <div className="flex gap-2">
              {(['CASH', 'CARD'] as const).map((m) => (
                <button key={m} type="button" aria-pressed={method === m} className={`${btn} ${method === m ? 'df-btn-dark' : 'df-btn-light'}`} onClick={() => setMethod(m)}>
                  {m === 'CASH' ? 'Cash' : 'Card machine'}
                </button>
              ))}
            </div>
            <p className="text-xs">Take the money first. The voucher is not a sale: the money is owed to the customer until they use it. Needs the internet.</p>
            <button type="button" className={`${btn} df-btn-primary`} disabled={busy || !campaign} onClick={() => void sell()}>
              {busy ? 'Selling...' : 'Sell and print'}
            </button>
          </>
        )}

        {sales.some((s) => s.status !== 'PENDING') && (
          <div>
            <h3 className="font-bold">Sold in this shift</h3>
            <ul className="divide-y text-sm" data-testid="voucher-sales">
              {sales
                .filter((s) => s.status !== 'PENDING')
                .map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-1">
                    <span>
                      {s.campaignName} ...{s.codeLast4 ?? '----'} · {money(s.amountMinor)} · {s.method === 'CASH' ? 'cash' : 'card'}
                      {s.status === 'VOIDED' && ' · taken back'}
                      {s.status === 'ABANDONED' && ' · cancelled'}
                    </span>
                    {s.status === 'SOLD' && voiding !== s.id && (
                      <button type="button" className={`${btn} df-btn-light`} onClick={() => setVoiding(s.id)}>
                        Take back
                      </button>
                    )}
                  </li>
                ))}
            </ul>
            {voiding && (
              <div className="flex flex-col gap-2 pt-2">
                <label className="df-label">
                  Why is it taken back?
                  <input aria-label="Take back reason" className="df-input" value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <details>
                  <summary className="cursor-pointer text-sm">Manager approval</summary>
                  <ApprovalFields onChange={setApproval} />
                </details>
                <div className="flex gap-2">
                  <button type="button" className={`${btn} df-btn-dark`} disabled={busy} onClick={() => void takeBack(voiding)}>
                    Take back the voucher
                  </button>
                  <button type="button" className={`${btn} df-btn-light`} onClick={() => setVoiding(null)}>
                    Keep it
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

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

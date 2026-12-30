import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, UtensilsCrossed } from 'lucide-react';
import { formatMinor } from '@dineflow/tax-core';
import type { CustomerView } from '../../shared/customer-display';
import { cn } from '../ui';

type Bill = Exclude<CustomerView, { kind: 'IDLE' }>;

/** The customer's window on the Windows till: listens to the main process and draws what it sends. */
export function CustomerScreen() {
  const [view, setView] = useState<CustomerView | null>(null);
  useEffect(() => {
    let live = true;
    let pushed = false;
    const stop = window.dineflowCustomer.onView((v) => {
      pushed = true;
      setView(v);
    });
    // A view pushed while this was on its way is newer; keep that one.
    void window.dineflowCustomer.getView().then((v) => live && !pushed && setView(v));
    return () => {
      live = false;
      stop();
    };
  }, []);

  return view ? <CustomerDisplay view={view} /> : <div className="h-screen bg-ink" />;
}

/**
 * What the customer sees: welcome, the order as it is rung up, what to pay,
 * then the change and a thank you. Nothing on it can be tapped. It only draws
 * the view it is given, so any window or device can show it. Sizes follow the
 * window, from a 7 inch pole display to a full monitor.
 */
export function CustomerDisplay({ view }: { view: CustomerView }) {
  return (
    <div className="h-screen cursor-none overflow-hidden bg-ink text-white select-none" data-testid="customer-screen" data-kind={view.kind}>
      {view.kind === 'IDLE' ? <Welcome view={view} /> : <BillView bill={view} />}
    </div>
  );
}

function Welcome({ view }: { view: CustomerView }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-[3vmin] p-[5vmin] text-center">
      <div className="grid h-[18vmin] w-[18vmin] place-items-center rounded-[4vmin] bg-gold text-ink">
        <UtensilsCrossed className="h-[10vmin] w-[10vmin]" />
      </div>
      <div className="text-[4vmin] text-gray-400">Welcome{view.businessName ? ' to' : ''}</div>
      {view.businessName && <h1 className="text-[9vmin] leading-tight font-bold">{view.businessName}</h1>}
      {view.branchName && <div className="text-[4vmin] text-gold">{view.branchName}</div>}
    </div>
  );
}

function BillView({ bill }: { bill: Bill }) {
  const money = (n: number) => formatMinor(n, 2);
  const last = useRef<HTMLLIElement>(null);
  // Long orders: keep the newest item in sight.
  useEffect(() => {
    // Not returned: newer Chromium answers with a promise, which React would take for a clean-up function.
    void last.current?.scrollIntoView({ block: 'end' });
  }, [bill.lines]);

  return (
    <div className="flex h-full landscape:flex-row portrait:flex-col">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas text-ink">
        <header className="flex items-baseline justify-between gap-4 border-b bg-white px-[4vmin] py-[2.5vmin]">
          <h1 className="truncate text-[4.5vmin] font-bold">{bill.businessName ?? 'Your order'}</h1>
          <span className="shrink-0 text-[3vmin] text-gray-500">
            {bill.itemCount} {bill.itemCount === 1 ? 'item' : 'items'}
          </span>
        </header>
        <ul className="min-h-0 flex-1 overflow-hidden px-[4vmin]" data-testid="customer-lines">
          {bill.lines.map((l, i) => (
            <li key={l.id} ref={i === bill.lines.length - 1 ? last : undefined} className="flex items-start gap-[2.5vmin] border-b py-[2vmin]">
              <span className="w-[8vmin] shrink-0 text-[4vmin] font-bold text-gold">{l.quantity} ×</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[4vmin] leading-snug font-semibold">
                  {l.name}
                  {l.free && <span className="ml-[1.5vmin] rounded-lg bg-emerald-100 px-[1.2vmin] text-[2.6vmin] font-bold text-emerald-800">FREE</span>}
                </span>
                {l.detail && <span className="block text-[2.8vmin] text-gray-500">{l.detail}</span>}
              </span>
              <span className="shrink-0 text-[4vmin] font-semibold tabular-nums">{money(l.amountMinor)}</span>
            </li>
          ))}
        </ul>
      </section>

      <aside className="flex flex-col justify-end gap-[2vmin] p-[4vmin] landscape:w-[42%] portrait:w-full">
        {bill.kind === 'PAID' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-[2vmin] text-center">
            <CheckCircle2 className="h-[14vmin] w-[14vmin] text-emerald-400" />
            <div className="text-[7vmin] font-bold">Thank you!</div>
            <div className="text-[3vmin] text-gray-400">Receipt {bill.receiptNo}</div>
          </div>
        )}
        <dl className="space-y-[1.2vmin] text-[3.4vmin] text-gray-300 tabular-nums">
          {bill.discountMinor > 0 && <Row label="Discount" value={`−${money(bill.discountMinor)}`} className="text-emerald-300" />}
          {bill.taxAddedMinor > 0 && <Row label="Tax" value={money(bill.taxAddedMinor)} />}
          {bill.serviceChargeMinor > 0 && <Row label={`Service charge ${bill.serviceChargeBasisPoints / 100}%`} value={money(bill.serviceChargeMinor)} />}
          {(bill.kind === 'PAID' || bill.paidMinor > 0) && <Row label="Total" value={money(bill.totalMinor)} />}
          {bill.kind !== 'PAID' && bill.paidMinor > 0 && <Row label="Paid" value={`−${money(bill.paidMinor)}`} />}
          {bill.kind === 'PAID' && bill.cashReceivedMinor > 0 && <Row label="Cash received" value={money(bill.cashReceivedMinor)} />}
        </dl>
        {(bill.kind !== 'PAID' || bill.changeMinor > 0) && (
          <div className={cn('rounded-[3vmin] p-[3.5vmin]', bill.kind === 'ORDER' ? 'bg-ink2' : 'bg-gold text-ink')}>
            <div className="flex items-baseline justify-between gap-4 text-[3.6vmin] font-semibold">
              <span>{bill.kind === 'PAID' ? 'Your change' : bill.kind === 'PAYING' || bill.paidMinor > 0 ? 'To pay' : 'Total'}</span>
              <span>{bill.currencyCode}</span>
            </div>
            <div className="text-right text-[8.5vmin] landscape:text-[length:min(8.5vmin,5.2vw)] leading-tight font-bold tabular-nums" data-testid="customer-amount">
              {money(bill.kind === 'PAID' ? bill.changeMinor : bill.dueMinor)}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn('flex justify-between gap-4', className)}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

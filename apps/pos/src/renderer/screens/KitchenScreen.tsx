import { useEffect, useState } from 'react';
import type { KitchenTicketStatus } from '@dineflow/shared-types';
import type { KitchenTicketView } from '../../shared/kitchen';

const NEXT: Record<KitchenTicketStatus, KitchenTicketStatus | null> = { NEW: 'PREPARING', PREPARING: 'READY', READY: 'DONE', DONE: null };
const PREV: Record<KitchenTicketStatus, KitchenTicketStatus | null> = { NEW: null, PREPARING: 'NEW', READY: 'PREPARING', DONE: 'READY' };
const ACTION: Record<KitchenTicketStatus, string> = { NEW: 'Start', PREPARING: 'Ready', READY: 'Served', DONE: '' };
const CHANNEL = { DINE_IN: 'Dine in', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' } as const;

/** Minutes since the ticket was made; amber after 10, red after 20. */
function age(createdAt: string, now: number) {
  const minutes = Math.floor((now - Date.parse(createdAt)) / 60_000);
  return { minutes, tone: minutes >= 20 ? 'bg-red-600 text-white' : minutes >= 10 ? 'bg-amber-400' : 'bg-slate-200' };
}

/**
 * The kitchen display. Reads this till's own database, so it works with the
 * internet down. Big touch targets: tap to move a ticket on, "Back" to undo.
 */
export function KitchenScreen({ standalone }: { standalone: boolean }) {
  const [tickets, setTickets] = useState<KitchenTicketView[]>([]);
  const [done, setDone] = useState<KitchenTicketView[]>([]);
  const [station, setStation] = useState<string>('');
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void window.dineflow.kitchen.list(station || undefined).then((t) => live && setTickets(t));
    void window.dineflow.kitchen.done().then((t) => live && setDone(t));
    return () => {
      live = false;
    };
  }, [station, tick]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      setTick((t) => t + 1);
    }, 3_000);
    return () => clearInterval(timer);
  }, []);

  const move = async (t: KitchenTicketView, to: KitchenTicketStatus | null) => {
    if (!to) return;
    const r = await window.dineflow.kitchen.setStatus(t.id, to);
    setMessage(r.ok ? null : r.message);
    setTick((n) => n + 1);
  };
  const stations = [...new Set([...tickets, ...done].map((t) => t.station))].sort();

  return (
    <div className={`flex flex-col gap-3 bg-slate-800 p-4 text-white ${standalone ? 'h-screen' : 'min-h-0 flex-1 rounded-xl'}`}>
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold">Kitchen</h1>
        <select aria-label="Station" className="rounded p-2 text-slate-900" value={station} onChange={(e) => setStation(e.target.value)}>
          <option value="">All stations</option>
          {stations.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <span className="ml-auto" data-testid="ticket-count">
          {tickets.length} tickets waiting
        </span>
        {!standalone && (
          <button type="button" className="rounded bg-slate-600 px-3 py-2" onClick={() => void window.dineflow.kitchen.openWindow()}>
            Open on another screen
          </button>
        )}
      </div>
      {message && (
        <p role="alert" className="rounded bg-amber-100 p-2 text-amber-900">
          {message}
        </p>
      )}
      <div className="grid flex-1 auto-rows-min grid-cols-4 gap-3 overflow-y-auto">
        {tickets.map((t) => {
          const a = age(t.createdAt, now);
          return (
            <article key={t.id} data-testid="kitchen-ticket" className={`flex flex-col rounded-xl text-slate-900 ${t.kind === 'CANCEL' ? 'bg-red-100' : 'bg-white'}`}>
              <header className={`flex items-baseline justify-between rounded-t-xl p-2 ${a.tone}`}>
                <span className="text-2xl font-bold">#{t.number}</span>
                <span className="font-bold">{t.tableLabel ? `Table ${t.tableLabel}` : `${CHANNEL[t.channel]} ${t.customerName ?? ''}`}</span>
                <span>{a.minutes} min</span>
              </header>
              <div className="flex-1 p-3">
                {t.kind === 'CANCEL' && <p className="font-bold text-red-700">CANCEL: stop making</p>}
                <p className="text-xs text-slate-500">
                  {t.station} · {t.receiptNo} {t.printed ? '' : '· not printed'}
                </p>
                <ul>
                  {t.lines.map((l) => (
                    <li key={l.id} className={l.voided ? 'line-through opacity-50' : ''}>
                      <span className="text-lg font-bold">
                        {l.quantity} × {l.name}
                      </span>
                      {(l.variantName || l.modifiers.length > 0) && <div className="text-sm">{[l.variantName, ...l.modifiers.map((m) => `+ ${m}`)].filter(Boolean).join(', ')}</div>}
                      {l.note && <div className="text-sm font-bold text-red-700">{l.note}</div>}
                    </li>
                  ))}
                </ul>
              </div>
              <footer className="flex gap-2 p-2">
                {PREV[t.status] && (
                  <button type="button" className="rounded bg-slate-200 px-3 py-3" onClick={() => void move(t, PREV[t.status])}>
                    Back
                  </button>
                )}
                <button
                  type="button"
                  className={`flex-1 rounded px-3 py-3 text-lg font-bold text-white ${t.status === 'NEW' ? 'bg-sky-700' : t.status === 'PREPARING' ? 'bg-emerald-700' : 'bg-slate-900'}`}
                  onClick={() => void move(t, NEXT[t.status])}
                >
                  {t.kind === 'CANCEL' && t.status === 'NEW' ? 'Seen' : ACTION[t.status]}
                </button>
                <button type="button" aria-label={`Reprint ticket ${t.number}`} className="rounded bg-slate-200 px-3 py-3" onClick={() => void window.dineflow.kitchen.reprint(t.id).then((r) => setMessage(r.ok ? null : r.message))}>
                  ⎙
                </button>
              </footer>
            </article>
          );
        })}
      </div>
      {done.length > 0 && (
        <details>
          <summary className="cursor-pointer">Recently served (tap to bring back)</summary>
          <div className="flex flex-wrap gap-2 pt-2">
            {done.map((t) => (
              <button key={t.id} type="button" className="rounded bg-slate-600 px-3 py-2" onClick={() => void move(t, 'READY')}>
                #{t.number} {t.tableLabel ? `Table ${t.tableLabel}` : t.receiptNo}
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import type { KitchenTicketStatus } from '@dineflow/shared-types';
import { ChefHat, MonitorUp, Printer } from 'lucide-react';
import type { KitchenTicketView } from '../../shared/kitchen';
import { newArrivals } from '../chime';
import { Notice, cn } from '../ui';

const NEXT: Record<KitchenTicketStatus, KitchenTicketStatus | null> = { NEW: 'PREPARING', PREPARING: 'READY', READY: 'DONE', DONE: null };
const PREV: Record<KitchenTicketStatus, KitchenTicketStatus | null> = { NEW: null, PREPARING: 'NEW', READY: 'PREPARING', DONE: 'READY' };
const ACTION: Record<KitchenTicketStatus, string> = { NEW: 'Start', PREPARING: 'Ready', READY: 'Served', DONE: '' };
const CHANNEL = { DINE_IN: 'Dine in', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' } as const;

/**
 * Minutes since the ticket was made. With a station target from the cloud:
 * amber from two thirds of it, red once it is late. Without: amber after 10,
 * red after 20.
 */
function age(createdAt: string, now: number, targetMinutes?: number) {
  const minutes = Math.floor((now - Date.parse(createdAt)) / 60_000);
  const red = targetMinutes ?? 20;
  const amber = targetMinutes ? Math.ceil((targetMinutes * 2) / 3) : 10;
  return { minutes, late: minutes >= red, tone: minutes >= red ? 'bg-red-600 text-white' : minutes >= amber ? 'bg-amber-400 text-ink' : 'bg-gray-100 text-gray-700' };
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
  const [ring] = useState(newArrivals);
  const [config, setConfig] = useState<{ code: string; name: string; targetMinutes: number }[]>([]);

  useEffect(() => {
    void window.dineflow.kitchen.stations().then(setConfig);
  }, []);
  const nameOf = (code: string) => config.find((c) => c.code === code)?.name ?? code;
  const targetOf = (code: string) => config.find((c) => c.code === code)?.targetMinutes;

  useEffect(() => {
    let live = true;
    void window.dineflow.kitchen.list(station || undefined).then((t) => {
      if (!live) return;
      setTickets(t);
      ring(t.map((x) => x.id));
    });
    void window.dineflow.kitchen.done().then((t) => live && setDone(t));
    return () => {
      live = false;
    };
  }, [station, tick, ring]);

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

  const columns: { status: KitchenTicketStatus; label: string; dot: string }[] = [
    { status: 'NEW', label: 'New', dot: 'bg-red-500' },
    { status: 'PREPARING', label: 'Preparing', dot: 'bg-orange-500' },
    { status: 'READY', label: 'Ready', dot: 'bg-sky-500' },
  ];

  return (
    <div className={cn('flex flex-col gap-3', standalone ? 'h-screen bg-canvas p-4' : 'min-h-0 flex-1')}>
      <div className="flex items-center gap-3">
        <ChefHat size={26} />
        <h1 className="text-2xl font-bold">Kitchen</h1>
        <select aria-label="Station" className="df-input h-10 w-48" value={station} onChange={(e) => setStation(e.target.value)}>
          <option value="">All stations</option>
          {stations.map((s) => (
            <option key={s} value={s}>
              {nameOf(s)}
            </option>
          ))}
        </select>
        <span className="df-pill ml-auto bg-white text-gray-700 shadow-sm" data-testid="ticket-count">
          {tickets.length} tickets waiting
        </span>
        {!standalone && (
          <button type="button" data-testid="kitchen-window" className="df-btn df-btn-light h-10" onClick={() => void window.dineflow.kitchen.openWindow()}>
            <MonitorUp size={16} />
            Open on another screen
          </button>
        )}
      </div>
      {message && (
        <Notice tone="amber" alert>
          {message}
        </Notice>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-3 gap-4">
        {columns.map((col) => {
          const list = tickets.filter((t) => t.status === col.status);
          return (
            <section key={col.status} className="flex min-h-0 flex-col rounded-2xl bg-gray-200/60 p-3">
              <div className="flex items-center gap-2 px-1 pb-3 font-bold">
                <span className={cn('h-3 w-3 rounded-full', col.dot)} />
                {col.label}
                <span className="ml-auto rounded-full bg-white px-2.5 text-sm">{list.length}</span>
              </div>
              <div className="space-y-3 overflow-y-auto">
                {list.map((t) => {
                  const a = age(t.createdAt, now, targetOf(t.station));
                  return (
                    <article
                      key={t.id}
                      data-testid="kitchen-ticket"
                      className={cn('flex flex-col rounded-2xl border-2 bg-white shadow-sm', t.kind === 'CANCEL' ? 'border-red-500 bg-red-50' : a.late ? 'border-red-400' : 'border-transparent')}
                    >
                      <header className="flex items-center justify-between gap-2 p-4 pb-1">
                        <span className="text-xl font-black">#{t.number}</span>
                        <span className="rounded-lg bg-ink px-2.5 py-1 text-xs font-bold text-white">
                          {t.tableLabel ? `Table ${t.tableLabel}` : `${CHANNEL[t.channel]} ${t.customerName ?? ''}`}
                        </span>
                      </header>
                      <div className="flex justify-between px-4 text-xs text-gray-500">
                        <span>
                          {nameOf(t.station)} · {t.receiptNo} {t.printed ? '' : '· not printed'}
                        </span>
                        <span className={cn('rounded-full px-2 font-bold', a.tone)}>{a.minutes} min{a.late ? ' · late' : ''}</span>
                      </div>
                      <div className="flex-1 px-4 pt-3">
                        {t.kind === 'CANCEL' && <p className="font-bold text-red-700">CANCEL: stop making</p>}
                        <ul className="space-y-1.5">
                          {t.lines.map((l) => (
                            <li key={l.id} className={l.voided ? 'line-through opacity-50' : ''}>
                              <span className="text-base font-bold">
                                {l.quantity} × {l.name}
                              </span>
                              {(l.variantName || l.modifiers.length > 0) && <div className="text-sm text-gray-600">{[l.variantName, ...l.modifiers.map((m) => `+ ${m}`)].filter(Boolean).join(', ')}</div>}
                              {l.note && <div className="mt-0.5 rounded bg-orange-50 px-2 py-1 text-xs font-semibold text-orange-700">⚠ {l.note}</div>}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <footer className="flex gap-2 p-3">
                        {PREV[t.status] && (
                          <button type="button" className="df-btn df-btn-light shrink-0 px-3" onClick={() => void move(t, PREV[t.status])}>
                            Back
                          </button>
                        )}
                        <button
                          type="button"
                          className={cn('df-btn min-w-0 flex-1 px-3 text-base text-white', t.status === 'NEW' ? 'bg-orange-500 hover:bg-orange-600' : t.status === 'PREPARING' ? 'bg-sky-600 hover:bg-sky-700' : 'bg-emerald-600 hover:bg-emerald-700')}
                          onClick={() => void move(t, NEXT[t.status])}
                        >
                          {t.kind === 'CANCEL' && t.status === 'NEW' ? 'Seen' : ACTION[t.status]}
                        </button>
                        <button
                          type="button"
                          aria-label={`Reprint ticket ${t.number}`}
                          className="df-btn df-btn-light shrink-0 px-3"
                          onClick={() => void window.dineflow.kitchen.reprint(t.id).then((r) => setMessage(r.ok ? null : r.message))}
                        >
                          <Printer size={18} />
                        </button>
                      </footer>
                    </article>
                  );
                })}
                {list.length === 0 && (
                  <div className="py-8 text-center text-sm text-gray-400">
                    <ChefHat className="mx-auto mb-1" />
                    Nothing here
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {done.length > 0 && (
        <details className="df-card p-3">
          <summary className="cursor-pointer font-semibold">Recently served (tap to bring back)</summary>
          <div className="flex flex-wrap gap-2 pt-2">
            {done.map((t) => (
              <button key={t.id} type="button" className="df-btn df-btn-light h-10" onClick={() => void move(t, 'READY')}>
                #{t.number} {t.tableLabel ? `Table ${t.tableLabel}` : t.receiptNo}
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

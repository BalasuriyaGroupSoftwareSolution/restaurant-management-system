import { useState } from 'react';
import { CalendarClock, Users, X } from 'lucide-react';
import type { TillFloorPlan, TillReservation } from '@dineflow/shared-types';
import type { OrderSummary } from '../../shared/orders';
import { Dialog, cn, useNow } from '../ui';

/** Which open orders sit at each table label. Labels are compared without case or spaces. */
export function tableOrders(open: OrderSummary[]) {
  const byLabel = new Map<string, OrderSummary[]>();
  for (const o of open) {
    if (!o.tableLabel) continue;
    const key = o.tableLabel.trim().toLowerCase();
    byLabel.set(key, [...(byLabel.get(key) ?? []), o]);
  }
  return byLabel;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The next booking on each table that starts within two hours (or is late), by table id. */
export function upcomingByTable(bookings: TillReservation[], now: number) {
  const soon = new Map<string, TillReservation>();
  for (const b of [...bookings].sort((x, y) => Date.parse(x.startsAt) - Date.parse(y.startsAt))) {
    if (b.status !== 'BOOKED' || Date.parse(b.startsAt) > now + 2 * 3600_000) continue;
    for (const t of b.tableIds) if (!soon.has(t)) soon.set(t, b);
  }
  return soon;
}

/**
 * The floor plan (tables module): free tables in white, tables with an open
 * order in gold with the bill and how long they have sat. Tap a free table to
 * start a dine-in order there (after the number of guests); tap a taken one
 * to open its order.
 */
export function TablesView({
  plans,
  open,
  bookings,
  money,
  onOpen,
  onStart,
  onClose,
}: {
  plans: TillFloorPlan[];
  open: OrderSummary[];
  bookings: TillReservation[];
  money: (minor: number) => string;
  onOpen: (orderId: string) => void;
  onStart: (label: string, guests: number) => void;
  onClose: () => void;
}) {
  const [planId, setPlanId] = useState(plans[0]?.id ?? '');
  const [seating, setSeating] = useState<{ label: string; seats: number } | null>(null);
  const now = useNow(30_000);
  const plan = plans.find((p) => p.id === planId) ?? plans[0];
  const taken = tableOrders(open);
  const booked = upcomingByTable(bookings, now);
  const later = bookings.filter((b) => b.status === 'BOOKED' && Date.parse(b.startsAt) > now - 30 * 60_000).slice(0, 6);
  if (!plan) return null;
  const busy = plan.tables.filter((t) => taken.has(t.label.trim().toLowerCase())).length;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-canvas p-4" role="dialog" aria-label="Tables">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-xl font-bold">Tables</h2>
        <div className="flex gap-1 rounded-xl bg-gray-100 p-1">
          {plans.map((p) => (
            <button key={p.id} type="button" className={cn('h-9 rounded-lg px-3 text-sm font-semibold', p.id === plan.id ? 'bg-white text-ink shadow' : 'text-gray-500')} onClick={() => setPlanId(p.id)}>
              {p.name}
            </button>
          ))}
        </div>
        <span className="text-sm text-gray-500">
          {busy} of {plan.tables.length} taken
        </span>
        <button type="button" aria-label="Close tables" className="df-btn ml-auto h-10 bg-white" onClick={onClose}>
          <X size={18} />
          Close
        </button>
      </div>
      {later.length > 0 && (
        <div className="mb-3 flex items-center gap-2 overflow-x-auto text-sm" data-testid="bookings">
          <CalendarClock size={16} className="shrink-0 text-blue-700" />
          {later.map((b) => (
            <span key={b.reference} className="df-pill shrink-0 bg-blue-50 text-blue-900">
              {clock(b.startsAt)} · {b.guestName} ({b.partySize})
            </span>
          ))}
        </div>
      )}
      <div
        className="grid min-h-0 flex-1 gap-2 rounded-2xl bg-white p-3 shadow-sm"
        style={{ gridTemplateColumns: `repeat(${plan.width}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${plan.height}, minmax(0, 1fr))` }}
      >
        {plan.tables.map((t) => {
          const orders = taken.get(t.label.trim().toLowerCase()) ?? [];
          const first = orders[0];
          const minutes = first ? Math.floor((now - Date.parse(first.openedAt)) / 60_000) : 0;
          const booking = booked.get(t.id);
          return (
            <button
              key={t.id}
              type="button"
              data-testid="table"
              aria-label={`Table ${t.label}${first ? ', taken' : ', free'}`}
              className={cn(
                'flex flex-col items-center justify-center border-2 p-1 text-center transition',
                t.shape === 'ROUND' ? 'rounded-full' : 'rounded-xl',
                first ? 'border-gold bg-gold/30 text-ink' : booking ? 'border-blue-300 bg-blue-50 hover:border-ink' : 'border-gray-200 bg-gray-50 hover:border-ink',
              )}
              style={{ gridColumn: `${t.x + 1} / span ${t.w}`, gridRow: `${t.y + 1} / span ${t.h}` }}
              onClick={() => (first ? onOpen(first.id) : setSeating({ label: t.label, seats: t.seats }))}
            >
              <span className="text-lg font-bold">{t.label}</span>
              {first ? (
                <span className="text-xs">
                  {money(orders.reduce((s, o) => s + o.totalMinor, 0))} · {minutes} min{orders.length > 1 ? ` · ${orders.length} bills` : ''}
                </span>
              ) : booking ? (
                <span className="text-xs text-blue-900">
                  Booked {clock(booking.startsAt)} · {booking.guestName} ({booking.partySize})
                </span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-gray-500">
                  <Users size={12} />
                  {t.seats}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {seating && (
        <Dialog label="Guests" title={`Table ${seating.label}: how many guests?`}>
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: Math.max(8, seating.seats) }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={cn('df-btn h-14 text-lg', n === seating.seats ? 'df-btn-primary' : 'bg-gray-100')}
                onClick={() => {
                  setSeating(null);
                  onStart(seating.label, n);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <button type="button" className="df-btn mt-3 w-full bg-gray-100" onClick={() => setSeating(null)}>
            Cancel
          </button>
        </Dialog>
      )}
    </div>
  );
}

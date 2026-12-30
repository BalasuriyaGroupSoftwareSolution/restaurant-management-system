import { useCallback, useEffect, useRef, useState } from 'react';
import { Bike, Globe, Monitor, Smartphone } from 'lucide-react';
import type { IncomingList, IncomingOrder } from '../../shared/ipc-contract';
import { newArrivals } from '../chime';
import { Dialog, Notice, cn } from '../ui';

const POLL_MS = 15_000;
const SOURCE = { ONLINE: { label: 'Online', icon: Globe }, KIOSK: { label: 'Kiosk', icon: Monitor }, WAITER: { label: 'Waiter', icon: Smartphone } } as const;
const CHANNEL = { DINE_IN: 'Eat in', TAKEAWAY: 'Pickup', DELIVERY: 'Delivery' } as const;
const money = (minor: number) => (minor / 100).toFixed(2);

/**
 * Orders from the online store, kiosks and waiter phones (Phase 6). The till
 * asks DineFlow Cloud every 15 seconds; Take makes the till order and sends
 * it to the kitchen, Decline tells the customer why.
 */
export function IncomingOrders({ canTake, canManage, onTaken }: { canTake: boolean; canManage: boolean; onTaken: (receiptNo: string) => void }) {
  const [state, setState] = useState<IncomingList>({ enabled: false, online: true, autoWaiter: false, orders: [] });
  const [ring] = useState(newArrivals);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [declining, setDeclining] = useState<IncomingOrder | null>(null);
  const [reason, setReason] = useState('');

  const taking = useRef(false);
  /** Orders that could not be taken by themselves; someone must look at these. */
  const byHand = useRef(new Set<string>());
  const taken = useRef(onTaken);
  useEffect(() => {
    taken.current = onTaken;
  });

  const load = useCallback(async () => {
    const now = await window.dineflow.incoming.list();
    setState(now);
    if (now.online) ring(now.orders.map((o) => o.id));
    if (!now.autoWaiter || !canTake || taking.current) return;
    taking.current = true;
    try {
      let left = now.orders;
      for (const o of now.orders.filter((x) => x.source === 'WAITER' && !byHand.current.has(x.id))) {
        const r = await window.dineflow.incoming.accept(o.id);
        if (!r.ok) {
          if (!r.wait) byHand.current.add(o.id);
          continue;
        }
        taken.current(r.receiptNo);
        left = left.filter((x) => x.id !== o.id);
        setState({ ...now, orders: left });
      }
    } finally {
      taking.current = false;
    }
  }, [canTake, ring]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  if (!state.enabled) return null;
  const count = state.orders.length;

  const take = async (o: IncomingOrder) => {
    setBusy(o.id);
    setProblem(null);
    const r = await window.dineflow.incoming.accept(o.id);
    setBusy(null);
    if (!r.ok) setProblem(r.message);
    else onTaken(r.receiptNo);
    await load();
  };
  const decline = async () => {
    if (!declining) return;
    setBusy(declining.id);
    const r = await window.dineflow.incoming.reject(declining.id, reason);
    setBusy(null);
    if (!r.ok) setProblem(r.message);
    setDeclining(null);
    setReason('');
    await load();
  };

  return (
    <>
      <button
        type="button"
        data-testid="incoming-button"
        onClick={() => setOpen(true)}
        className={cn('df-pill self-start', count ? 'animate-pulse bg-gold text-ink' : 'bg-gray-100 text-gray-600', !state.online && 'bg-amber-50 text-amber-800')}
      >
        <Globe size={14} />
        {!state.online ? 'Online orders: cannot reach the cloud' : count ? `${count} new order${count === 1 ? '' : 's'} waiting` : 'No new online orders'}
      </button>
      {open && (
        <Dialog label="Incoming orders" title="Online, kiosk and waiter orders" width="w-[44rem]">
          {problem && (
            <div className="mt-3">
              <Notice tone="red">{problem}</Notice>
            </div>
          )}
          {!canTake && (
            <div className="mt-3">
              <Notice>You can see these, but taking orders needs someone who may take orders.</Notice>
            </div>
          )}
          <div className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto">
            {count === 0 && <p className="text-gray-500">Nothing waiting.</p>}
            {state.orders.map((o) => {
              const Icon = SOURCE[o.source].icon;
              return (
                <div key={o.id} className={cn('rounded-2xl border p-4', o.missed ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-white')}>
                  <div className="flex items-center gap-2">
                    <Icon size={18} />
                    <strong className="text-lg">{o.number}</strong>
                    <span className="df-pill bg-gray-100 text-gray-700">
                      {o.channel === 'DELIVERY' && <Bike size={14} />}
                      {CHANNEL[o.channel]}
                      {o.tableLabel ? ` · table ${o.tableLabel}` : ''}
                    </span>
                    <span className="ml-auto text-sm text-gray-500">{new Date(o.placedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  {(o.customerName || o.customerPhone) && (
                    <p className="mt-1 text-sm">
                      {o.customerName} {o.customerPhone && <span className="text-gray-500">· {o.customerPhone}</span>}
                    </p>
                  )}
                  {o.deliveryAddress && <p className="text-sm text-gray-600">{o.deliveryAddress}</p>}
                  <ul className="mt-2 text-sm">
                    {o.lines.map((l, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="font-semibold">{l.quantity} ×</span>
                        <span className="flex-1">
                          {l.name}
                          {l.variantName && ` (${l.variantName})`}
                          {l.modifiers.length > 0 && <span className="text-gray-500"> + {l.modifiers.join(', ')}</span>}
                          {l.note && <span className="block text-xs text-amber-700">{l.note}</span>}
                        </span>
                        <span>{money(l.totalMinor)}</span>
                      </li>
                    ))}
                  </ul>
                  {!!o.serviceChargeMinor && (
                    <p className="flex text-sm text-gray-600">
                      <span className="flex-1">Service charge</span>
                      <span>{money(o.serviceChargeMinor)}</span>
                    </p>
                  )}
                  {o.note && <p className="mt-1 text-sm text-amber-800">{o.note}</p>}
                  {o.scheduledFor && <p className="mt-1 text-sm font-semibold text-blue-800">For {new Date(o.scheduledFor).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</p>}
                  {o.voucherCode && <p className="mt-1 text-sm text-emerald-800">Voucher {o.voucherCode}: apply it when taking payment</p>}
                  {!!o.pointsToRedeem && (
                    <p className="mt-1 text-sm text-emerald-800">
                      Use {o.pointsToRedeem} points ({money(o.pointsValueMinor ?? 0)}) when taking payment
                    </p>
                  )}
                  <div className="mt-3 flex items-center gap-2">
                    <strong>
                      {money(o.totalMinor)}
                      {o.deliveryFeeMinor > 0 && <span className="text-sm font-normal text-gray-500"> + {money(o.deliveryFeeMinor)} delivery</span>}
                    </strong>
                    <button type="button" className="df-btn df-btn-light ml-auto h-10" disabled={!canTake || busy !== null} onClick={() => setDeclining(o)}>
                      Decline
                    </button>
                    <button type="button" className="df-btn df-btn-primary h-10" disabled={!canTake || busy !== null} onClick={() => void take(o)}>
                      {busy === o.id ? 'Taking…' : 'Take and send to kitchen'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {declining && (
            <div className="mt-4 rounded-2xl bg-gray-50 p-4">
              <p className="mb-2 font-semibold">Why decline {declining.number}? The customer sees this.</p>
              <div className="mb-2 flex flex-wrap gap-2">
                {['Kitchen closed', 'Sold out', 'Too busy right now', 'Outside our delivery area'].map((r) => (
                  <button key={r} type="button" className="df-pill bg-white text-gray-700" onClick={() => setReason(r)}>
                    {r}
                  </button>
                ))}
              </div>
              <input aria-label="Reason" className="df-input w-full" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" className="df-btn df-btn-light h-10" onClick={() => setDeclining(null)}>
                  Keep it
                </button>
                <button type="button" className="df-btn df-btn-primary h-10" disabled={!reason.trim() || busy !== null} onClick={() => void decline()}>
                  Decline order
                </button>
              </div>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={state.autoWaiter} disabled={!canManage} onChange={(e) => void window.dineflow.incoming.setAutoWaiter(e.target.checked).then((r) => (r.ok ? load() : setProblem(r.message)))} />
              Send waiters&apos; orders to the kitchen by themselves{canManage ? '' : ' (a manager can change this)'}
            </label>
            <button type="button" className="df-btn df-btn-light h-10" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

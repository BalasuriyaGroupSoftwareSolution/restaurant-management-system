import { useCallback, useEffect, useState } from 'react';
import { money, orderApi, readDeviceToken } from './ordering-api';
import './Ordering.scss';

interface Tracked {
  number: string;
  branch: string;
  channel: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  placedAt: string;
  totalMinor: number;
  serviceChargeMinor?: number;
  deliveryFeeMinor: number;
  lines: { name: string; variantName: string | null; modifiers: string[]; quantity: number; totalMinor: number }[];
  stage: 'SCHEDULED' | 'WAITING' | 'DECLINED' | 'PREPARING' | 'READY' | 'ON_THE_WAY' | 'COMPLETED' | 'MISSED';
  reason: string | null;
  scheduledFor?: string | null;
  voucherCode?: string | null;
  pointsToRedeem?: number;
}

const KEY = 'df_order_track';
const STAGE: Record<Tracked['stage'], string> = {
  SCHEDULED: 'Booked for later. The restaurant starts it in good time.',
  WAITING: 'Waiting for the restaurant to confirm',
  DECLINED: 'The restaurant could not take this order',
  PREPARING: 'Confirmed. The kitchen is preparing it.',
  READY: 'Ready',
  ON_THE_WAY: 'On the way',
  COMPLETED: 'Done. Enjoy!',
  MISSED: 'Not confirmed yet. Please call the restaurant.',
};
const STEPS: Tracked['stage'][] = ['WAITING', 'PREPARING', 'READY', 'COMPLETED'];
const STEP_LABEL: Partial<Record<Tracked['stage'], string>> = { WAITING: 'Sent', PREPARING: 'Confirmed', READY: 'Ready', ON_THE_WAY: 'On the way', COMPLETED: 'Done' };

/** A customer's order, updated every 15 seconds. The link is the key, so it is kept on this device only. */
export const TrackPage = () => {
  const [token] = useState(() => readDeviceToken(KEY));
  const [order, setOrder] = useState<Tracked | null>(null);
  const [error, setError] = useState<string | null>(token ? null : 'This tracking link is not complete.');
  const load = useCallback(async () => {
    if (!token) return;
    try {
      setOrder(await orderApi<Tracked>(`/public/order/track/${token}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [token]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  const steps = order?.channel === 'DELIVERY' ? (['WAITING', 'PREPARING', 'ON_THE_WAY', 'COMPLETED'] as Tracked['stage'][]) : STEPS;
  const at = order ? steps.indexOf(order.stage) : -1;
  return (
    <div className="ord-page">
      <div className="ord-card ord-narrow">
        {error && !order && <p>{error}</p>}
        {order && (
          <>
            <h1>Order {order.number}</h1>
            <p className="ord-muted">{order.branch}</p>
            {order.scheduledFor && <p className="ord-note">For {new Date(order.scheduledFor).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>}
            {(order.voucherCode || !!order.pointsToRedeem) && (
              <p className="ord-muted ord-small">
                {[order.voucherCode && `Voucher ${order.voucherCode}`, order.pointsToRedeem && `${order.pointsToRedeem} points`].filter(Boolean).join(' and ')} taken off when you pay.
              </p>
            )}
            <p className={`ord-stage is-${order.stage.toLowerCase()}`} aria-live="polite">
              {STAGE[order.stage]}
              {order.reason && `: ${order.reason}`}
            </p>
            {at >= 0 && (
              <ol className="ord-steps">
                {steps.map((s, i) => (
                  <li key={s} className={i <= at ? 'is-done' : ''}>
                    {STEP_LABEL[s]}
                  </li>
                ))}
              </ol>
            )}
            <ul className="ord-basket">
              {order.lines.map((l, i) => (
                <li key={i}>
                  <span>{l.quantity} ×</span>
                  <span className="ord-basket-label">
                    {[l.name, l.variantName, l.modifiers.join(', ')].filter(Boolean).join(' · ')}
                  </span>
                  <span>{money('', l.totalMinor).trim()}</span>
                </li>
              ))}
            </ul>
            {!!order.serviceChargeMinor && (
              <p className="ord-total">
                <span>Service charge</span>
                <strong>{money('', order.serviceChargeMinor).trim()}</strong>
              </p>
            )}
            <p className="ord-total">
              <span>Total{order.deliveryFeeMinor ? ' with delivery' : ''}</span>
              <strong>{money('', order.totalMinor + order.deliveryFeeMinor).trim()}</strong>
            </p>
          </>
        )}
      </div>
    </div>
  );
};

import { useCallback, useEffect, useRef, useState } from 'react';
import { Basket, MenuPicker } from './menu-basket';
import type { ServiceChargeSettings } from '@dineflow/shared-types';
import { basketServiceCharge, basketTotal, money, orderApi, readDeviceToken, toChoices, type BasketLine, type PublicMenu } from './ordering-api';
import { enqueue, flush, isOffline, newClientRef, queued, registerOfflineCache } from './offline-outbox';
import './Ordering.scss';

interface DeviceInfo {
  kind: 'KIOSK' | 'WAITER';
  name: string;
  restaurant: string;
  branch: string;
  currencyCode: string;
  vouchers?: boolean;
  serviceCharge?: ServiceChargeSettings;
  menu: PublicMenu;
}

const KEY = 'df_kiosk_token';
/** Back to the welcome screen after this long without a touch. */
const IDLE_MS = 90_000;

/**
 * The self-service kiosk (Phase 6): customers choose, say eat in or take
 * away, and pay at the counter with their order number. The order goes to
 * the branch's tills, which send it to the kitchen.
 */
export const KioskPage = () => {
  const [token, setToken] = useState(() => readDeviceToken(KEY));
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<'welcome' | 'menu' | 'details' | 'done'>('welcome');
  const [channel, setChannel] = useState<'DINE_IN' | 'TAKEAWAY'>('DINE_IN');
  const [lines, setLines] = useState<BasketLine[]>([]);
  const [name, setName] = useState('');
  const [placed, setPlaced] = useState<{ number: string; totalMinor: number; offline?: boolean } | null>(null);
  const [waiting, setWaiting] = useState(() => queued('kiosk').length);
  const [busy, setBusy] = useState(false);
  const [voucher, setVoucher] = useState('');
  const [voucherOk, setVoucherOk] = useState<{ ok: true; campaignName: string; applyMinor: number } | { ok: false; message: string } | null>(null);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => {
    setStep('welcome');
    setLines([]);
    setName('');
    setVoucher('');
    setVoucherOk(null);
    setPlaced(null);
    setError(null);
  }, []);

  // Works offline: the page and menu come from this kiosk's cache, and orders wait here until the connection is back.
  useEffect(() => registerOfflineCache('/kiosk'), []);
  useEffect(() => {
    if (!token) return;
    const send = () => void flush('kiosk', token).then((r) => setWaiting(r.left));
    const first = setTimeout(send, 0);
    const t = setInterval(send, 20_000);
    window.addEventListener('online', send);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      window.removeEventListener('online', send);
    };
  }, [token]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const i = await orderApi<DeviceInfo>('/ordering-device', { token });
      if (i.kind !== 'KIOSK') throw new Error('This link is for a waiter phone, not a kiosk');
      setInfo(i);
    } catch (e) {
      if ((e as { status?: number }).status === 401) {
        localStorage.removeItem(KEY);
        setToken(null);
      }
      setError((e as Error).message);
    }
  }, [token]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    // The menu changes during the day (sold out, prices): fetch it again every 5 minutes.
    const t = setInterval(() => void load(), 5 * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  // Any touch keeps the session; going quiet starts again for the next customer.
  useEffect(() => {
    const touch = () => {
      if (idle.current) clearTimeout(idle.current);
      idle.current = setTimeout(reset, step === 'done' ? 20_000 : IDLE_MS);
    };
    touch();
    window.addEventListener('pointerdown', touch);
    return () => {
      window.removeEventListener('pointerdown', touch);
      if (idle.current) clearTimeout(idle.current);
    };
  }, [reset, step]);

  if (!token) {
    return (
      <div className="ord-page ord-kiosk">
        <div className="ord-card ord-narrow">
          <h1>Kiosk not connected</h1>
          <p>A manager adds this kiosk in DineFlow Cloud (Online orders, Kiosks and waiter phones) and opens the link once here.</p>
          {error && <p className="ord-warn">{error}</p>}
        </div>
      </div>
    );
  }
  if (!info) return <div className="ord-page ord-kiosk">{error && <p className="ord-warn">{error}</p>}</div>;
  const cur = info.currencyCode;

  const items = basketTotal(lines);
  const service = basketServiceCharge(info.serviceCharge, channel, items);
  const place = async () => {
    setBusy(true);
    setError(null);
    const body = { channel, lines: toChoices(lines), customerName: name.trim() || null, voucherCode: voucherOk?.ok ? voucher.trim() : null };
    const clientRef = newClientRef();
    try {
      const r = await orderApi<{ number: string; totalMinor: number }>('/ordering-device/orders', { method: 'POST', token, body: { ...body, clientRef } });
      setPlaced(r);
      setStep('done');
    } catch (e) {
      if (isOffline(e)) {
        enqueue('kiosk', { clientRef, createdAt: new Date().toISOString(), label: name.trim() || 'Kiosk order', body });
        setWaiting(queued('kiosk').length);
        setPlaced({ number: clientRef.slice(0, 4).toUpperCase(), totalMinor: items + service, offline: true });
        setStep('done');
      } else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (step === 'welcome') {
    return (
      <div className="ord-page ord-kiosk">
        <div className="ord-welcome">
          <h1>{info.restaurant}</h1>
          <p>Order here and pay at the counter</p>
          <div className="ord-welcome-choices">
            <button type="button" onClick={() => (setChannel('DINE_IN'), setStep('menu'))}>
              Eat here
            </button>
            <button type="button" onClick={() => (setChannel('TAKEAWAY'), setStep('menu'))}>
              Take away
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (step === 'done' && placed) {
    return (
      <div className="ord-page ord-kiosk" onPointerDown={reset}>
        <div className="ord-welcome">
          <p>{placed.offline ? 'Your order code' : 'Your order number'}</p>
          <h1 className="ord-big-number">{placed.number}</h1>
          {placed.offline ? (
            <p>We are offline for a moment. Your order is saved on this kiosk and goes to the counter as soon as the connection is back. Show this code and pay about {money(cur, placed.totalMinor)} at the counter.</p>
          ) : (
            <p>Please pay {money(cur, placed.totalMinor)} at the counter. We will call your number.</p>
          )}
          <button type="button" className="ord-btn ord-btn-primary" onClick={reset}>
            Done
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="ord-page ord-kiosk">
      <div className="ord-layout">
        <MenuPicker menu={info.menu} currency={cur} lines={lines} onChange={setLines} big />
        <aside className="ord-card ord-side">
          <h2>{channel === 'DINE_IN' ? 'Eat here' : 'Take away'}</h2>
          <Basket currency={cur} lines={lines} onChange={setLines} />
          {service > 0 && (
            <p className="ord-total">
              <span>Service charge {info.serviceCharge!.basisPoints / 100}%</span>
              <strong>{money(cur, service)}</strong>
            </p>
          )}
          {lines.length > 0 && (
            <p className="ord-total">
              <span>Total</span>
              <strong>{money(cur, items + service)}</strong>
            </p>
          )}
          {step === 'details' && (
            <label>
              Your name, so we can call you (optional)
              <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          )}
          {step === 'details' && info.vouchers && (
            <label>
              Got a voucher? (optional)
              <span className="ord-row">
                <input
                  maxLength={40}
                  value={voucher}
                  onChange={(e) => {
                    setVoucher(e.target.value);
                    setVoucherOk(null);
                  }}
                />
                <button
                  type="button"
                  className="ord-btn"
                  disabled={!voucher.trim()}
                  onClick={() =>
                    void orderApi<{ ok: true; campaignName: string; applyMinor: number } | { ok: false; message: string }>('/ordering-device/voucher-check', { method: 'POST', token, body: { code: voucher, lines: toChoices(lines), channel } })
                      .then(setVoucherOk)
                      .catch((e: Error) => setVoucherOk({ ok: false, message: e.message }))
                  }
                >
                  Check
                </button>
              </span>
              {voucherOk && (voucherOk.ok ? <span className="ord-ok">{voucherOk.campaignName}{voucherOk.applyMinor ? `: ${money(cur, voucherOk.applyMinor)} off at the counter` : ': taken off at the counter'}</span> : <span className="ord-warn">{voucherOk.message}</span>)}
            </label>
          )}
          {waiting > 0 && <p className="ord-warn">Offline: {waiting === 1 ? '1 order is' : `${waiting} orders are`} waiting to go to the counter.</p>}
          {error && <p className="ord-warn">{error}</p>}
          {step === 'menu' ? (
            <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={!lines.length} onClick={() => setStep('details')}>
              Finish
            </button>
          ) : (
            <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={!lines.length || busy} onClick={() => void place()}>
              {busy ? 'Sending…' : 'Order and pay at the counter'}
            </button>
          )}
          <button type="button" className="ord-btn ord-btn-light ord-wide" onClick={reset}>
            Start again
          </button>
        </aside>
      </div>
    </div>
  );
};

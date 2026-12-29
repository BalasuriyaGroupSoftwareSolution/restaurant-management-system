import { useCallback, useEffect, useState } from 'react';
import { clearFailed, enqueue, failed, flush, isOffline, newClientRef, queued, registerOfflineCache, type Failed } from './offline-outbox';
import { Basket, MenuPicker } from './menu-basket';
import type { ServiceChargeSettings } from '@dineflow/shared-types';
import { basketServiceCharge, basketTotal, money, orderApi, readDeviceToken, toChoices, type BasketLine, type PublicMenu } from './ordering-api';
import './Ordering.scss';

interface DeviceInfo {
  kind: 'KIOSK' | 'WAITER';
  name: string;
  restaurant: string;
  branch: string;
  currencyCode: string;
  staff: { id: string; name: string }[];
  serviceCharge?: ServiceChargeSettings;
  menu: PublicMenu;
}
interface Sent {
  id: string;
  number: string;
  tableLabel: string | null;
  totalMinor: number;
  placedAt: string;
  receiptNo: string | null;
  stage: string;
  reason: string | null;
}

const KEY = 'df_waiter_token';
const STAGE: Record<string, string> = { WAITING: 'Waiting for the till', DECLINED: 'Declined', PREPARING: 'In the kitchen', READY: 'Ready', COMPLETED: 'Paid', MISSED: 'Not taken: tell the till', ON_THE_WAY: 'On the way' };

/**
 * The waiter app (Phase 6): sign in with the till PIN, take a table's order,
 * and send it to the branch's tills, which put it on the table and send it
 * to the kitchen. The PIN stays in memory only and is checked with each order.
 */
export const WaiterPage = () => {
  const [token, setToken] = useState(() => readDeviceToken(KEY));
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [who, setWho] = useState<{ staffId: string; name: string; pin: string } | null>(null);
  const [picked, setPicked] = useState<string>('');
  const [pin, setPin] = useState('');
  const [table, setTable] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<BasketLine[]>([]);
  const [sent, setSent] = useState<Sent[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(() => queued('waiter').length);
  const [refused, setRefused] = useState<Failed[]>(() => failed('waiter'));

  const fail = useCallback((e: unknown) => {
    if ((e as { status?: number }).status === 401 && /not connected/.test((e as Error).message)) {
      localStorage.removeItem(KEY);
      setToken(null);
    }
    setError((e as Error).message);
  }, []);
  const load = useCallback(async () => {
    if (!token) return;
    try {
      const i = await orderApi<DeviceInfo>('/ordering-device', { token });
      if (i.kind !== 'WAITER') throw new Error('This link is for a kiosk, not a waiter phone');
      setInfo(i);
    } catch (e) {
      fail(e);
    }
  }, [token, fail]);
  // Works offline: the page and menu come from this phone's cache; orders wait here and go when the connection is back.
  useEffect(() => registerOfflineCache('/waiter'), []);
  useEffect(() => {
    if (!token || !who) return;
    const send = () =>
      void flush('waiter', token, (id) => (id === who.staffId ? who.pin : null)).then((r) => {
        setWaiting(r.left);
        setRefused(failed('waiter'));
        if (r.sent.length) setNotice(`Sent now that the connection is back: ${r.sent.join(', ')}`);
      });
    const first = setTimeout(send, 0);
    const t = setInterval(send, 20_000);
    window.addEventListener('online', send);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      window.removeEventListener('online', send);
    };
  }, [token, who]);
  const loadSent = useCallback(async () => {
    if (!token) return;
    try {
      setSent(await orderApi<Sent[]>('/ordering-device/orders', { token }));
    } catch {
      // Shown again on the next try.
    }
  }, [token]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 5 * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);
  useEffect(() => {
    if (!who) return;
    const first = setTimeout(() => void loadSent(), 0);
    const t = setInterval(() => void loadSent(), 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [who, loadSent]);

  if (!token) {
    return (
      <div className="ord-page">
        <div className="ord-card ord-narrow">
          <h1>Waiter phone not connected</h1>
          <p>A manager adds this phone in DineFlow Cloud (Online orders, Kiosks and waiter phones) and opens the link once here.</p>
          {error && <p className="ord-warn">{error}</p>}
        </div>
      </div>
    );
  }
  if (!info) return <div className="ord-page">{error && <p className="ord-warn">{error}</p>}</div>;
  const cur = info.currencyCode;

  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await orderApi<{ staffId: string; name: string }>('/ordering-device/sign-in', { method: 'POST', token, body: { staffId: picked, pin } });
      setWho({ ...r, pin });
      setPin('');
    } catch (e) {
      fail(e);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  if (!who) {
    return (
      <div className="ord-page">
        <div className="ord-card ord-narrow">
          <h1>{info.restaurant}</h1>
          <p className="ord-muted">
            {info.branch} · {info.name}
          </p>
          <label>
            Who are you?
            <select value={picked} onChange={(e) => setPicked(e.target.value)}>
              <option value="">Choose…</option>
              {info.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Till PIN
            <input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          </label>
          {error && <p className="ord-warn">{error}</p>}
          <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={!picked || pin.length < 4 || busy} onClick={() => void signIn()}>
            Sign in
          </button>
        </div>
      </div>
    );
  }

  const send = async () => {
    setBusy(true);
    setError(null);
    const body = { channel: 'DINE_IN', tableLabel: table, note: note || null, lines: toChoices(lines) };
    const clientRef = newClientRef();
    try {
      const r = await orderApi<{ number: string }>('/ordering-device/orders', { method: 'POST', token, body: { ...body, staffId: who.staffId, pin: who.pin, clientRef } });
      setNotice(`${r.number} for table ${table} sent to the till`);
      setLines([]);
      setNote('');
      void loadSent();
    } catch (e) {
      if (isOffline(e)) {
        enqueue('waiter', { clientRef, createdAt: new Date().toISOString(), label: `Table ${table}`, staffId: who.staffId, body });
        setWaiting(queued('waiter').length);
        setNotice(`No connection: the order for table ${table} is saved on this phone and goes to the till by itself when the connection is back.`);
        setLines([]);
        setNote('');
        return;
      }
      fail(e);
      if ((e as { status?: number }).status === 401 || (e as { status?: number }).status === 403) setWho(null);
    } finally {
      setBusy(false);
    }
  };

  const items = basketTotal(lines);
  const service = basketServiceCharge(info.serviceCharge, 'DINE_IN', items);
  return (
    <div className="ord-page">
      <header className="ord-head">
        <div>
          <h1>{info.branch}</h1>
          <p className="ord-muted">Signed in as {who.name}</p>
        </div>
        <button type="button" className="ord-btn ord-btn-light" onClick={() => (setWho(null), setLines([]))}>
          Sign out
        </button>
      </header>
      {notice && <p className="ord-ok">{notice}</p>}
      {waiting > 0 && <p className="ord-warn">Offline: {waiting === 1 ? '1 order is' : `${waiting} orders are`} waiting on this phone to go to the till.</p>}
      {refused.length > 0 && (
        <p className="ord-warn">
          The till could not take: {refused.map((f) => `${f.label} (${f.reason})`).join('; ')}. Take these again.{' '}
          <button
            type="button"
            className="ord-btn"
            onClick={() => {
              clearFailed('waiter');
              setRefused([]);
            }}
          >
            OK
          </button>
        </p>
      )}
      <div className="ord-layout">
        <MenuPicker menu={info.menu} currency={cur} lines={lines} onChange={setLines} />
        <aside className="ord-card ord-side">
          <label>
            Table
            <input maxLength={40} value={table} onChange={(e) => setTable(e.target.value)} placeholder="For example: 4" />
          </label>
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
          <label>
            Note for the till
            <input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {error && <p className="ord-warn">{error}</p>}
          <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={!lines.length || !table.trim() || busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send order'}
          </button>
          {sent.length > 0 && (
            <>
              <h2>Sent today</h2>
              <ul className="ord-basket">
                {sent.map((s) => (
                  <li key={s.id}>
                    <strong>{s.number}</strong>
                    <span className="ord-basket-label">
                      {s.tableLabel ? `Table ${s.tableLabel}` : ''} · {STAGE[s.stage] ?? s.stage}
                      {s.reason && `: ${s.reason}`}
                    </span>
                    <span>{money(cur, s.totalMinor)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};

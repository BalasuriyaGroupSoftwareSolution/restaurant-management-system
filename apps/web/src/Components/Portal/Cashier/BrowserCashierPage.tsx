import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveBranchMenu, type BranchMenu, type BranchMenuProduct, type PosOrder, type PosShift, type SyncPullResponse } from '@dineflow/shared-types';
import { formatMinor } from '@dineflow/tax-core';
import { API_URL } from '../../../constants';
import {
  CashierApiError,
  getStaffDirectory,
  getSyncState,
  pairBrowserTerminal,
  pullMenu,
  pushEvents,
  signInStaff,
  type BrowserTerminal,
  type CashierStaff,
} from './cashier-api';
import {
  amountInputToMinor,
  branchDate,
  CASHIER_TAX_PACK,
  cartTotals,
  closeBrowserShift,
  createPaidOrder,
  money,
  openBrowserShift,
  type CartLine,
} from './cashier-core';
import {
  applySyncResults,
  getState,
  loadMenuRows,
  loadTerminal,
  nextReceiptSequence,
  pendingEvents,
  recentOrders,
  rejectedEvents,
  saveSale,
  saveShiftAndEvents,
  setState,
  storeMenuPage,
  storeSession,
  storeTerminal,
  type CachedOrder,
  type CashierSession,
  type StoredEvent,
} from './cashier-store';
import './BrowserCashierPage.scss';

const IDLE_LOCK_MS = 10 * 60_000;
const MAX_MENU_PAGES = 200;

type MenuSettings = SyncPullResponse['settings'];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong';
}

function isAuthFailure(error: unknown): boolean {
  return error instanceof CashierApiError && (error.status === 401 || error.status === 403);
}

function sessionActive(session: CashierSession | null): session is CashierSession {
  return !!session && Date.now() - Date.parse(session.lastActivityAt) < IDLE_LOCK_MS;
}

function eventWithoutLocalFields(event: StoredEvent) {
  return {
    idempotencyKey: event.idempotencyKey,
    type: event.type,
    aggregateId: event.aggregateId,
    payload: event.payload,
    createdAt: event.createdAt,
  };
}

export function BrowserCashierPage() {
  const [ready, setReady] = useState(false);
  const [terminal, setTerminal] = useState<BrowserTerminal | null>(null);
  const [staffDirectory, setStaffDirectory] = useState<CashierStaff[]>([]);
  const [session, setSession] = useState<CashierSession | null>(null);
  const [menu, setMenu] = useState<BranchMenu | null>(null);
  const [settings, setSettings] = useState<MenuSettings | null>(null);
  const [shift, setShift] = useState<PosShift | null>(null);
  const [orders, setOrders] = useState<CachedOrder[]>([]);
  const [rejected, setRejected] = useState<StoredEvent[]>([]);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sequenceReady, setSequenceReady] = useState(false);
  const syncing = useRef(false);
  const sessionRef = useRef<CashierSession | null>(null);
  const lastActivityWrite = useRef(0);

  const refreshMenu = useCallback(async (device: BrowserTerminal) => {
    let cursor = await getState<string>('menu-cursor');
    let response: SyncPullResponse | null = null;
    for (let page = 0; page < MAX_MENU_PAGES; page++) {
      response = await pullMenu(device, cursor);
      await storeMenuPage(response);
      cursor = response.cursor;
      if (!response.hasMore) break;
    }
    if (!response || response.hasMore) throw new Error('The menu download did not finish. Try again before selling.');
    const rows = await loadMenuRows();
    const localMenu = resolveBranchMenu(rows, device.branchId, response.settings.currencyCode);
    setSettings(response.settings);
    setMenu(localMenu);
    if (response.settings.countryCode !== 'LK') {
      setError(`Browser cashier tax rules are not available for ${response.settings.countryCode} yet.`);
    } else if (response.settings.taxPackVersion !== CASHIER_TAX_PACK.version) {
      setError('This browser cashier needs an update to match the restaurant tax pack. Do not take sales here yet.');
    } else {
      setError(null);
    }
  }, []);

  const refreshDirectory = useCallback(async (device: BrowserTerminal) => {
    const directory = await getStaffDirectory(device);
    setStaffDirectory(directory.staff);
  }, []);

  const syncOutbox = useCallback(async (device: BrowserTerminal) => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      const events = (await pendingEvents()).slice(0, 50);
      if (events.length) {
        const response = await pushEvents(device, events.map(eventWithoutLocalFields));
        await applySyncResults(response.results);
      }
      setRejected(await rejectedEvents());
      setOrders(await recentOrders());
      setNotice(null);
    } catch (e) {
      if (isAuthFailure(e)) setError(`This tablet terminal is no longer authorized. Ask a manager to check the Tills page. ${messageOf(e)}`);
      else setNotice(`Saved on this tablet; upload will retry when the connection is back. ${messageOf(e)}`);
    } finally {
      syncing.current = false;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [device, savedSession, savedShift, cachedSettings, cachedSequence, savedOrders, savedRejected] = await Promise.all([
          loadTerminal(),
          getState<CashierSession>('session'),
          getState<PosShift>('shift'),
          getState<MenuSettings>('menu-settings'),
          getState<number>('receipt-sequence'),
          recentOrders(),
          rejectedEvents(),
        ]);
        if (!alive) return;
        setSequenceReady(cachedSequence !== null);
        if (device) {
          setTerminal(device);
          const rows = await loadMenuRows();
          if (cachedSettings && rows.categories.length) {
            setSettings(cachedSettings);
            setMenu(resolveBranchMenu(rows, device.branchId, cachedSettings.currencyCode));
          }
          if (navigator.onLine) {
            try {
              const server = await getSyncState(device);
              const sequence = Math.max(cachedSequence ?? 0, server.lastReceiptSeq);
              await setState('receipt-sequence', sequence);
              if (!alive) return;
              setSequenceReady(true);
              await refreshMenu(device);
              await refreshDirectory(device);
              await syncOutbox(device);
            } catch (e) {
              if (!alive) return;
              setNotice(`Using the saved tablet data. Online refresh failed: ${messageOf(e)}`);
            }
          }
        }
        if (alive) {
          setShift(savedShift);
          setOrders(savedOrders);
          setRejected(savedRejected);
          const validSession = sessionActive(savedSession) ? savedSession : null;
          setSession(validSession);
          sessionRef.current = validSession;
          if (savedSession && !validSession) await storeSession(null);
        }
      } catch (e) {
        if (alive) setError(`Could not open this tablet's offline data: ${messageOf(e)}`);
      } finally {
        if (alive) {
          setBusy(false);
          setReady(true);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshDirectory, refreshMenu, syncOutbox]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      if (terminal) {
        void refreshMenu(terminal).catch((e: unknown) => setNotice(`Menu refresh failed: ${messageOf(e)}`));
        void refreshDirectory(terminal).catch((e: unknown) => setNotice(`Staff refresh failed: ${messageOf(e)}`));
        void syncOutbox(terminal);
      }
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [terminal, refreshDirectory, refreshMenu, syncOutbox]);

  useEffect(() => {
    if (!terminal) return;
    const timer = window.setInterval(() => void syncOutbox(terminal), 5_000);
    return () => window.clearInterval(timer);
  }, [terminal, syncOutbox]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const activity = () => {
      const current = sessionRef.current;
      const now = Date.now();
      if (!current || now - lastActivityWrite.current < 15_000) return;
      lastActivityWrite.current = now;
      const updated = { ...current, lastActivityAt: new Date(now).toISOString() };
      sessionRef.current = updated;
      setSession(updated);
      void storeSession(updated).catch((e: unknown) => setError(`Could not save the cashier session: ${messageOf(e)}`));
    };
    const lockIfIdle = () => {
      const current = sessionRef.current;
      if (!current || Date.now() - Date.parse(current.lastActivityAt) < IDLE_LOCK_MS) return;
      sessionRef.current = null;
      setSession(null);
      void storeSession(null);
      setNotice(online ? 'Cashier locked after 10 minutes idle. Sign in again to continue.' : 'Cashier locked after 10 minutes idle. Reconnect to sign in again.');
    };
    const timer = window.setInterval(lockIfIdle, 10_000);
    window.addEventListener('pointerdown', activity);
    window.addEventListener('keydown', activity);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', activity);
      window.removeEventListener('keydown', activity);
    };
  }, [session, online]);

  const pair = async (code: string, label: string) => {
    setBusy(true);
    setError(null);
    try {
      const device = await pairBrowserTerminal(code, label);
      await storeTerminal(device);
      setTerminal(device);
      const server = await getSyncState(device);
      await setState('receipt-sequence', server.lastReceiptSeq);
      setSequenceReady(true);
      await refreshMenu(device);
      await refreshDirectory(device);
      setNotice('Tablet paired. Sign in online once; the session can keep working through a connection outage.');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const login = async (staffId: string, pin: string) => {
    if (!terminal || !online) {
      setError('Connect to the internet to sign in or switch staff.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const staff = await signInStaff(terminal, staffId, pin);
      const signedInAt = new Date().toISOString();
      const next = { staffId: staff.id, displayName: staff.displayName, role: staff.role, signedInAt, lastActivityAt: signedInAt };
      await storeSession(next);
      setSession(next);
      sessionRef.current = next;
      setNotice(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await storeSession(null);
    sessionRef.current = null;
    setSession(null);
    setStaffDirectory([]);
    if (online && terminal) void refreshDirectory(terminal).catch((e: unknown) => setError(messageOf(e)));
  };

  const openShift = async (openingFloatMinor: number) => {
    if (!terminal || !session || !settings) return;
    setBusy(true);
    try {
      const created = openBrowserShift(terminal.terminalCode, session, settings.timeZone, openingFloatMinor);
      await saveShiftAndEvents(created.shift, [created.event]);
      setShift(created.shift);
      await syncOutbox(terminal);
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const closeShift = async (countedCashMinor: number) => {
    if (!terminal || !session || !shift) return;
    setBusy(true);
    try {
      const closed = closeBrowserShift(shift, session, countedCashMinor);
      await saveShiftAndEvents(closed.shift, [closed.event]);
      setShift(closed.shift);
      await syncOutbox(terminal);
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const finishSale = async (cart: CartLine[], payment: { method: 'CASH'; tenderedMinor: number } | { method: 'CARD_TERMINAL'; reference: string; cardLast4: string | null }) => {
    if (!terminal || !session || !shift || !settings || !menu) throw new Error('The cashier is not ready to sell');
    if (settings.countryCode !== 'LK' || settings.taxPackVersion !== CASHIER_TAX_PACK.version) throw new Error('Tax rules are not current. Do not take sales here.');
    let serverSequence = await getState<number>('receipt-sequence');
    if (online) {
      try {
        const server = await getSyncState(terminal);
        serverSequence = Math.max(serverSequence ?? 0, server.lastReceiptSeq);
        await setState('receipt-sequence', serverSequence);
        setSequenceReady(true);
      } catch (e) {
        if (isAuthFailure(e)) throw new Error('The tablet terminal is no longer authorized; contact a manager before selling.', { cause: e });
      }
    }
    if (serverSequence === null) throw new Error('Connect this tablet to DineFlow once before taking its first sale.');
    const sequence = await nextReceiptSequence(serverSequence);
    const created = createPaidOrder({
      terminalCode: terminal.terminalCode,
      receiptSequence: sequence,
      session,
      shift,
      currencyCode: settings.currencyCode,
      timeZone: settings.timeZone,
      serviceCharge: settings.serviceCharge,
      lines: cart,
      payment,
    });
    const cached: CachedOrder = {
      id: created.order.id,
      receiptNo: created.order.receiptNo,
      totalMinor: created.order.totalMinor,
      paidAt: created.order.paidAt!,
      synced: false,
    };
    await saveSale(cached, created.nextShift, created.events);
    setShift(created.nextShift);
    setOrders((items) => [cached, ...items].slice(0, 20));
    setNotice(`${created.order.receiptNo} saved${online ? '; uploading' : ' offline'}.`);
    setError(null);
    if (online) await syncOutbox(terminal);
    return created.order;
  };

  const refreshOnline = async () => {
    if (!terminal) return;
    setBusy(true);
    try {
      const server = await getSyncState(terminal);
      const cached = await getState<number>('receipt-sequence');
      const sequence = Math.max(cached ?? 0, server.lastReceiptSeq);
      await setState('receipt-sequence', sequence);
      setSequenceReady(true);
      await refreshMenu(terminal);
      await refreshDirectory(terminal);
      await syncOutbox(terminal);
      setNotice('Tablet menu, staff and pending sales refreshed.');
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (!ready) return <main className="browser-cashier cashier-centered"><p>Opening tablet cashier…</p></main>;
  if (!terminal) return <PairTablet onPair={pair} busy={busy} error={error} />;
  if (!session) return <StaffSignIn staff={staffDirectory} online={online} busy={busy} error={error} notice={notice} onSignIn={login} onRefresh={() => void refreshOnline()} />;
  if (!settings || !menu) return <div className="browser-cashier"><p role="status">Loading the saved tablet menu…</p>{error && <p role="alert">{error}</p>}</div>;

  return (
    <CashierTill
      terminal={terminal}
      session={session}
      shift={shift}
      menu={menu}
      settings={settings}
      online={online}
      busy={busy}
      error={error}
      notice={notice}
      orders={orders}
      rejected={rejected}
      sequenceReady={sequenceReady}
      onOpenShift={openShift}
      onCloseShift={closeShift}
      onSale={finishSale}
      onLogout={logout}
      onRefresh={() => void refreshOnline()}
    />
  );
}

function PairTablet({ onPair, busy, error }: { onPair: (code: string, label: string) => void; busy: boolean; error: string | null }) {
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('Tablet browser');
  return (
    <main className="browser-cashier cashier-centered">
      <section className="cashier-card cashier-narrow">
        <p className="cashier-eyebrow">DineFlow browser cashier</p>
        <h1>Pair this tablet</h1>
        <p>In the manager dashboard, create a separate till for this tablet and show its one-time pairing code.</p>
        <p className="cashier-warning">Do not pair this tablet with an active PC till. Pairing again replaces that terminal's current device credentials.</p>
        <label>Tablet name<input value={label} maxLength={120} onChange={(event) => setLabel(event.target.value)} /></label>
        <label>One-time pairing code<input value={code} autoComplete="one-time-code" maxLength={8} onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></label>
        {error && <p role="alert" className="cashier-error">{error}</p>}
        <button type="button" className="cashier-primary" disabled={busy || code.length !== 8 || !label.trim()} onClick={() => onPair(code, label.trim())}>
          {busy ? 'Pairing…' : 'Pair tablet'}
        </button>
        <small>API: {API_URL}</small>
      </section>
    </main>
  );
}

function StaffSignIn({ staff, online, busy, error, notice, onSignIn, onRefresh }: {
  staff: CashierStaff[];
  online: boolean;
  busy: boolean;
  error: string | null;
  notice: string | null;
  onSignIn: (staffId: string, pin: string) => void;
  onRefresh: () => void;
}) {
  const [staffId, setStaffId] = useState('');
  const [pin, setPin] = useState('');
  return (
    <main className="browser-cashier cashier-centered">
      <section className="cashier-card cashier-narrow">
        <p className="cashier-eyebrow">DineFlow browser cashier</p>
        <h1>Staff sign in</h1>
        {!online && <p className="cashier-warning">This tablet is offline. A valid session continues offline, but staff sign-in and switching require a connection.</p>}
        <label>Staff member
          <select value={staffId} onChange={(event) => setStaffId(event.target.value)}>
            <option value="">Choose staff</option>
            {staff.map((member) => <option key={member.id} value={member.id}>{member.displayName} · {member.role}</option>)}
          </select>
        </label>
        <label>PIN<input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} /></label>
        {error && <p role="alert" className="cashier-error">{error}</p>}
        {notice && <p role="status" className="cashier-notice">{notice}</p>}
        <button type="button" className="cashier-primary" disabled={busy || !online || !staffId || pin.length < 4} onClick={() => onSignIn(staffId, pin)}>
          {busy ? 'Checking…' : 'Sign in'}
        </button>
        {online && staff.length === 0 && <button type="button" className="cashier-secondary" disabled={busy} onClick={onRefresh}>Load staff list</button>}
      </section>
    </main>
  );
}

function CashierTill(props: {
  terminal: BrowserTerminal;
  session: CashierSession;
  shift: PosShift | null;
  menu: BranchMenu;
  settings: MenuSettings;
  online: boolean;
  busy: boolean;
  error: string | null;
  notice: string | null;
  orders: CachedOrder[];
  rejected: StoredEvent[];
  sequenceReady: boolean;
  onOpenShift: (openingFloatMinor: number) => void;
  onCloseShift: (countedCashMinor: number) => void;
  onSale: (cart: CartLine[], payment: { method: 'CASH'; tenderedMinor: number } | { method: 'CARD_TERMINAL'; reference: string; cardLast4: string | null }) => Promise<PosOrder>;
  onLogout: () => void;
  onRefresh: () => void;
}) {
  const [category, setCategory] = useState<string>('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [picker, setPicker] = useState<BranchMenuProduct | null>(null);
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState<import('@dineflow/shared-types').PosOrder | null>(null);
  const [cash, setCash] = useState('');
  const [reference, setReference] = useState('');
  const [last4, setLast4] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CARD_TERMINAL'>('CASH');
  const [float, setFloat] = useState('');
  const [counted, setCounted] = useState('');
  const [pageError, setPageError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const tradingDate = branchDate(props.settings.timeZone);
  const serviceCharge = props.settings.serviceCharge;
  const { totalMinor: total, serviceChargeMinor } = useMemo(() => cartTotals(CASHIER_TAX_PACK, cart, tradingDate, serviceCharge), [cart, tradingDate, serviceCharge]);
  const currency = props.settings.currencyCode;
  const products = props.menu.products.filter((product) => category === 'all' || product.categoryId === category);
  const canSell = props.settings.countryCode === 'LK' && props.settings.taxPackVersion === CASHIER_TAX_PACK.version && props.sequenceReady;

  const submitSale = async () => {
    setPageError(null);
    setSubmitting(true);
    try {
      const payment = paymentMethod === 'CASH'
        ? { method: 'CASH' as const, tenderedMinor: amountInputToMinor(cash || formatMinor(total, 2)) }
        : { method: 'CARD_TERMINAL' as const, reference, cardLast4: last4 || null };
      const sold = await props.onSale(cart, payment);
      setPaying(false);
      setReceipt(sold);
      setCart([]);
      setCash('');
      setReference('');
      setLast4('');
    } catch (e) {
      setPageError(messageOf(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="browser-cashier cashier-till">
      <header className="cashier-header">
        <div>
          <p className="cashier-eyebrow">{props.menu.branchId} · {props.terminal.terminalCode}</p>
          <h1>Cashier</h1>
          <p>Signed in as {props.session.displayName} · {props.session.role}</p>
        </div>
        <div className="cashier-header-actions">
          <span className={props.online ? 'cashier-online' : 'cashier-offline'}>{props.online ? 'Online' : 'Offline'}</span>
          <button type="button" className="cashier-secondary" disabled={props.busy || !props.online} onClick={props.onRefresh}>Refresh</button>
          <button type="button" className="cashier-secondary" onClick={props.onLogout}>Sign out</button>
        </div>
      </header>
      {props.error && <p role="alert" className="cashier-error">{props.error}</p>}
      {pageError && <p role="alert" className="cashier-error">{pageError}</p>}
      {props.notice && <p role="status" className="cashier-notice">{props.notice}</p>}
      {props.rejected.length > 0 && (
        <section className="cashier-warning" role="alert">
          {props.rejected.length} event(s) need a manager review before they are accepted:
          <ul>{props.rejected.slice(0, 5).map((event) => <li key={event.idempotencyKey}>{event.aggregateId}: {event.error}</li>)}</ul>
        </section>
      )}
      {!canSell && <p role="alert" className="cashier-error">Tax pack is unsupported or out of date. Sales are disabled until DineFlow is updated.</p>}
      {canSell && <p className="cashier-warning">Tablet cashier records base-price sales, cash or external card-terminal payments. Discounts, promotions, vouchers, loyalty, refunds and split payments still require the Windows POS.</p>}

      {!props.shift || props.shift.status !== 'OPEN' ? (
        <section className="cashier-card cashier-shift">
          <h2>Open a cash shift</h2>
          <p>Count the opening float. A shift is needed before the browser can record sales.</p>
          <label>Opening float<input inputMode="decimal" value={float} onChange={(event) => setFloat(event.target.value)} placeholder="0.00" /></label>
          <button type="button" className="cashier-primary" disabled={props.busy || !canSell} onClick={() => {
            try { props.onOpenShift(amountInputToMinor(float || '0')); setFloat(''); } catch (e) { setPageError(messageOf(e)); }
          }}>Open shift</button>
        </section>
      ) : (
        <>
          <div className="cashier-catalog">
            <section className="cashier-card">
              <div className="cashier-categories">
                <button type="button" className={category === 'all' ? 'selected' : ''} onClick={() => setCategory('all')}>All items</button>
                {props.menu.categories.map((item) => <button key={item.id} type="button" className={category === item.id ? 'selected' : ''} onClick={() => setCategory(item.id)}>{item.name}</button>)}
              </div>
              <div className="cashier-products">
                {products.map((product) => <button key={product.id} type="button" className="cashier-product" onClick={() => setPicker(product)}>
                  <strong>{product.name}</strong>
                  <span>{money(currency, product.priceMinor)}</span>
                  {product.variants.length > 0 && <small>{product.variants.length} sizes</small>}
                </button>)}
              </div>
            </section>
            <section className="cashier-card cashier-cart">
              <h2>Current sale</h2>
              {cart.length === 0 ? <p className="cashier-muted">Tap an item to add it.</p> : cart.map((line) => (
                <div className="cashier-cart-line" key={line.id}>
                  <div><strong>{line.product.name}{line.variantName ? ` · ${line.variantName}` : ''}</strong><small>{line.modifiers.map((item) => item.name).join(', ')}</small></div>
                  <div className="cashier-qty">
                    <button type="button" aria-label={`Remove one ${line.product.name}`} onClick={() => setCart((items) => items.map((item) => item.id === line.id ? { ...item, quantity: item.quantity - 1 } : item).filter((item) => item.quantity > 0))}>−</button>
                    <span>{line.quantity}</span>
                    <button type="button" aria-label={`Add one ${line.product.name}`} onClick={() => setCart((items) => items.map((item) => item.id === line.id ? { ...item, quantity: Math.min(999, item.quantity + 1) } : item))}>+</button>
                    <strong>{money(currency, (line.variantId ? line.product.variants.find((v) => v.id === line.variantId)?.priceMinor ?? 0 : line.product.priceMinor) * line.quantity + line.modifiers.reduce((sum, mod) => sum + mod.priceMinor, 0) * line.quantity)}</strong>
                  </div>
                </div>
              ))}
              {serviceChargeMinor > 0 && <p>Service charge {serviceCharge!.basisPoints / 100}% <span>{money(currency, serviceChargeMinor)}</span></p>}
              <div className="cashier-total"><span>Total</span><strong>{money(currency, total)}</strong></div>
              <button type="button" className="cashier-primary" disabled={!cart.length || !canSell} onClick={() => setPaying(true)}>Pay</button>
            </section>
          </div>
          {paying && <section className="cashier-dialog" role="dialog" aria-modal="true" aria-label="Take payment">
            <div className="cashier-card cashier-dialog-card">
              <button type="button" className="cashier-close" onClick={() => setPaying(false)}>Close</button>
              <h2>Take payment</h2>
              <p className="cashier-dialog-total">{money(currency, total)}</p>
              <div className="cashier-categories">
                <button type="button" className={paymentMethod === 'CASH' ? 'selected' : ''} onClick={() => setPaymentMethod('CASH')}>Cash</button>
                <button type="button" className={paymentMethod === 'CARD_TERMINAL' ? 'selected' : ''} onClick={() => setPaymentMethod('CARD_TERMINAL')}>External card machine</button>
              </div>
              {paymentMethod === 'CASH' ? <label>Cash received<input inputMode="decimal" value={cash} onChange={(event) => setCash(event.target.value)} placeholder={formatMinor(total, 2)} /></label> : <>
                <label>Approval code<input autoComplete="off" maxLength={12} value={reference} onChange={(event) => setReference(event.target.value.toUpperCase())} /></label>
                <label>Card last four (optional)<input inputMode="numeric" maxLength={4} value={last4} onChange={(event) => setLast4(event.target.value.replace(/\D/g, ''))} /></label>
                <p className="cashier-muted">Charge the bank's card machine first. DineFlow only records the approval code.</p>
              </>}
              {pageError && <p role="alert" className="cashier-error">{pageError}</p>}
              <button type="button" className="cashier-primary" disabled={submitting || props.busy} onClick={() => void submitSale()}>{submitting ? 'Saving…' : 'Save sale'}</button>
            </div>
          </section>}
          {receipt && <section className="cashier-dialog" role="dialog" aria-modal="true" aria-label="Sale receipt">
            <div className="cashier-card cashier-dialog-card cashier-receipt">
              <p className="cashier-eyebrow">DineFlow · {receipt.receiptNo}</p>
              <h2>{props.settings.receiptHeader.businessName}</h2>
              <p>{props.settings.receiptHeader.branchName}</p>
              {props.settings.receiptHeader.address && <p>{props.settings.receiptHeader.address}</p>}
              {props.settings.receiptHeader.phone && <p>{props.settings.receiptHeader.phone}</p>}
              <h2>Sale saved</h2>
              <p>{new Date(receipt.paidAt ?? receipt.openedAt).toLocaleString()}</p>
              <ul>{receipt.lines.map((line) => <li key={line.id}>{line.quantity} × {line.name}{line.variantName ? ` ${line.variantName}` : ''} <span>{money(currency, line.totalMinor)}</span></li>)}</ul>
              {receipt.serviceCharge && receipt.serviceCharge.totalMinor > 0 && <p>Service charge {receipt.serviceCharge.basisPoints / 100}% <span>{money(currency, receipt.serviceCharge.totalMinor)}</span></p>}
              <div className="cashier-total"><span>Total</span><strong>{money(currency, receipt.totalMinor)}</strong></div>
              <div className="cashier-tax-notice">{CASHIER_TAX_PACK.receiptNotice.lines.map((line) => <p key={line}>{line}</p>)}</div>
              <p className="cashier-muted">{props.online ? 'Upload will retry automatically if needed.' : 'This sale is saved on the tablet and will upload when online.'}</p>
              <div className="cashier-header-actions">
                <button type="button" className="cashier-secondary" onClick={() => window.print()}>Print receipt</button>
                <button type="button" className="cashier-primary" onClick={() => setReceipt(null)}>New sale</button>
              </div>
            </div>
          </section>}
          {picker && <ProductPicker product={picker} menu={props.menu} currency={currency} onCancel={() => setPicker(null)} onAdd={(line) => { setCart((items) => [...items, line]); setPicker(null); }} />}
        </>
      )}
      {props.shift?.status === 'OPEN' && (
        <section className="cashier-card cashier-shift-close">
          <div><strong>Shift cash expected: {money(currency, props.shift.totals.expectedCashMinor)}</strong><small>{props.shift.totals.orders} sale(s) · {props.online ? 'sync active' : 'offline queue saved'}</small></div>
          <label>Counted cash<input inputMode="decimal" value={counted} onChange={(event) => setCounted(event.target.value)} placeholder={formatMinor(props.shift.totals.expectedCashMinor, 2)} /></label>
          <button type="button" className="cashier-secondary" disabled={props.busy} onClick={() => {
            try { props.onCloseShift(amountInputToMinor(counted || formatMinor(props.shift!.totals.expectedCashMinor, 2))); setCounted(''); } catch (e) { setPageError(messageOf(e)); }
          }}>Close shift</button>
        </section>
      )}
      <section className="cashier-card cashier-recent">
        <h2>Recent sales</h2>
        {props.orders.length === 0 ? <p className="cashier-muted">No browser sales on this tablet yet.</p> : props.orders.slice(0, 5).map((order) => <div key={order.id}><span>{order.receiptNo}</span><strong>{money(currency, order.totalMinor)}</strong><small>{order.synced ? 'Uploaded' : 'Waiting to upload'}</small></div>)}
      </section>
      <section className="cashier-footer">
        <span>Trading date {tradingDate}</span>
        <span>{props.online ? 'Connected' : 'Offline · sales remain on this tablet'}</span>
      </section>
    </main>
  );
}

function ProductPicker({ product, menu, currency, onCancel, onAdd }: {
  product: BranchMenuProduct;
  menu: BranchMenu;
  currency: string;
  onCancel: () => void;
  onAdd: (line: CartLine) => void;
}) {
  const [variantId, setVariantId] = useState(product.variants.length === 1 ? product.variants[0]!.id : '');
  const [modifiers, setModifiers] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const variant = product.variants.find((item) => item.id === variantId);
  const groups = product.modifierGroupIds.map((id) => menu.modifierGroups.find((group) => group.id === id)).filter((group): group is BranchMenu['modifierGroups'][number] => !!group);
  const selectedModifiers = groups.flatMap((group) => group.modifiers.filter((modifier) => modifiers.includes(modifier.id)));
  const price = (variant?.priceMinor ?? product.priceMinor) + selectedModifiers.reduce((sum, modifier) => sum + modifier.priceMinor, 0);

  const add = () => {
    if (product.variants.length && !variant) return setError('Choose an item size first');
    for (const group of groups) {
      const count = group.modifiers.filter((modifier) => modifiers.includes(modifier.id)).length;
      if (count < group.minSelect || count > group.maxSelect) return setError(`Choose ${group.minSelect === group.maxSelect ? `exactly ${group.minSelect}` : `${group.minSelect} to ${group.maxSelect}`} option(s) for ${group.name}`);
    }
    onAdd({
      id: crypto.randomUUID(),
      product,
      variantId: variant?.id ?? null,
      variantName: variant?.name ?? null,
      modifiers: selectedModifiers,
      quantity,
    });
  };

  return (
    <section className="cashier-dialog" role="dialog" aria-modal="true" aria-label={`Choose ${product.name}`}>
      <div className="cashier-card cashier-dialog-card">
        <button type="button" className="cashier-close" onClick={onCancel}>Close</button>
        <h2>{product.name}</h2>
        {product.variants.length > 0 && <label>Size
          <select value={variantId} onChange={(event) => setVariantId(event.target.value)}>
            <option value="">Choose size</option>
            {product.variants.map((item) => <option key={item.id} value={item.id}>{item.name} · {money(currency, item.priceMinor)}</option>)}
          </select>
        </label>}
        {groups.map((group) => <fieldset key={group.id}>
          <legend>{group.name} {group.minSelect > 0 && <span>(choose at least {group.minSelect})</span>}</legend>
          {group.modifiers.map((modifier) => <label key={modifier.id} className="cashier-option">
            <input type="checkbox" checked={modifiers.includes(modifier.id)} onChange={(event) => {
              setModifiers((current) => event.target.checked
                ? (current.length < groups.reduce((sum, item) => sum + item.maxSelect, 0) ? [...current, modifier.id] : current)
                : current.filter((id) => id !== modifier.id));
            }} />
            <span>{modifier.name}</span><small>{modifier.priceMinor ? `+${money(currency, modifier.priceMinor)}` : ''}</small>
          </label>)}
        </fieldset>)}
        <label>Quantity<input type="number" min={1} max={999} value={quantity} onChange={(event) => setQuantity(Math.max(1, Math.min(999, Number(event.target.value) || 1)))} /></label>
        <div className="cashier-total"><span>Unit price</span><strong>{money(currency, price)}</strong></div>
        {error && <p role="alert" className="cashier-error">{error}</p>}
        <button type="button" className="cashier-primary" onClick={add}>Add to sale</button>
      </div>
    </section>
  );
}

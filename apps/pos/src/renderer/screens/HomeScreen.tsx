import { useEffect, useState, type ComponentType } from 'react';
import { ChefHat, Clock, Database, LogOut, RefreshCw, Settings, ShoppingCart, UtensilsCrossed } from 'lucide-react';
import type { BackupInfo, PosState, SellBlock } from '../../shared/ipc-contract';
import { usePos } from '../store';
import { Logo, Notice, cn, initials, useNow } from '../ui';
import { StatusPills } from './StatusBar';
import { MenuBrowser } from './MenuBrowser';
import { OrderScreen } from './OrderScreen';
import { ShiftPanel } from './ShiftPanel';
import { KitchenScreen } from './KitchenScreen';
import { PrinterSettings } from './PrinterSettings';
import { CustomerDisplaySettings } from './CustomerDisplaySettings';
import { HubSettings } from './HubSettings';
import { IncomingOrders } from './IncomingOrders';
import { SoldOut } from './SoldOut';

const BLOCK_TEXT: Record<SellBlock, string> = {
  NOT_PAIRED: 'This till is not paired.',
  DEVICE_REVOKED: 'This till was disabled.',
  CHECK_IN_OVERDUE: 'This till has not reached DineFlow Cloud for 72 hours. Connect it to the internet to sell again.',
  RESYNC_AFTER_RESTORE: 'A backup was restored. Connect to the internet so the till can catch up before selling.',
  NO_STAFF_DATA: 'Staff have not been downloaded yet.',
  MENU_NOT_LOADED: 'The menu has not been downloaded yet. Connect to the internet.',
  TAX_RULES_OUT_OF_DATE: 'DineFlow Cloud uses newer tax rules than this POS. Install the latest DineFlow POS update.',
};

type Page = 'orders' | 'kitchen' | 'settings';

/** What a downloaded update is waiting for, in words for the manager. */
const UPDATE_WAIT_TEXT: Record<NonNullable<PosState['update']['waitingFor']>, string> = {
  NOT_READY: 'It is still being checked.',
  FAILED_TOO_OFTEN: 'It failed to install 3 times, so the till stopped trying. Ask DineFlow support, or press Install now to try again.',
  RETRY_LATER: 'The last install did not finish. The till will try again in a little while.',
  POSTPONED: 'A manager postponed it.',
  OPEN_ORDERS: 'It installs by itself once every open order on this till is paid or closed.',
  IN_USE: 'It installs by itself after nobody has used this till for 15 minutes.',
  SHIFT_OPEN: 'It installs by itself after the shift is closed (or between 2 and 5 am).',
};

function shortTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * The till's home: sidebar on the left, status header on top, and the chosen
 * page (orders, kitchen or till settings) in the middle.
 */
export function HomeScreen({ state }: { state: PosState }) {
  const refresh = usePos((s) => s.refresh);
  const session = state.session!;
  const [page, setPage] = useState<Page>('orders');
  const [message, setMessage] = useState<string | null>(null);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [ordersTaken, setOrdersTaken] = useState(0);
  const now = new Date(useNow(1000));

  const act = async (work: () => Promise<{ ok: boolean; message?: string }>, done: string) => {
    const result = await work();
    setMessage(result.ok ? done : (result.message ?? 'Failed'));
    await refresh();
  };

  return (
    <div className="flex h-screen bg-canvas">
      {/* Sidebar: icons only on a small till (under 1280 px wide), so the menu gets the room. */}
      <aside className="flex w-[72px] shrink-0 flex-col bg-ink text-gray-300 xl:w-60">
        <div className="flex h-16 items-center justify-center border-b border-white/10 xl:justify-start xl:px-5">
          <div className="hidden xl:block">
            <Logo sub={`Till ${state.terminal?.terminalCode ?? ''} · v${state.appVersion}`} />
          </div>
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gold text-ink xl:hidden" title={`Till ${state.terminal?.terminalCode ?? ''} · v${state.appVersion}`}>
            <UtensilsCrossed size={20} />
          </div>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2 xl:p-3">
          <NavButton page={page} setPage={setPage} to="orders" label="Orders" icon={ShoppingCart} />
          <NavButton page={page} setPage={setPage} to="kitchen" label="Kitchen" icon={ChefHat} />
          <NavButton page={page} setPage={setPage} label="Shift" icon={Clock} onClick={() => setShiftOpen(true)} />
          <NavButton page={page} setPage={setPage} to="settings" label="Till settings" icon={Settings} />
        </nav>
        <div className="flex flex-col items-center gap-2 border-t border-white/10 p-3 xl:flex-row xl:gap-3 xl:p-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gold/90 font-bold text-ink" title={`${session.displayName} · ${session.role}`}>
            {initials(session.displayName)}
          </div>
          <div className="hidden min-w-0 xl:block">
            <div className="truncate text-sm font-semibold text-white">{session.displayName}</div>
            <div className="text-xs text-gray-500">{session.role}</div>
          </div>
          <button
            type="button"
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-2 hover:bg-white/10 xl:ml-auto"
            onClick={() =>
              void act(async () => {
                await window.dineflow.signOut();
                return { ok: true };
              }, 'Signed out')
            }
          >
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      {/* Header + page */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-4 border-b bg-white px-6">
          <div>
            <h1 className="font-bold">Hello, {session.displayName}</h1>
            <div className="text-xs text-gray-500">
              {now.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' })} · {now.toLocaleTimeString('en-GB')}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <StatusPills state={state} />
            <button type="button" className="df-pill bg-gray-100 text-gray-700 hover:bg-gray-200" onClick={() => void act(() => window.dineflow.checkIn(), 'Connected to DineFlow Cloud')}>
              <RefreshCw size={14} />
              Connect now
            </button>
            <button type="button" className="df-pill bg-gray-100 text-gray-700 hover:bg-gray-200" onClick={() => void act(() => window.dineflow.backupNow(), 'Backup made')}>
              <Database size={14} />
              Back up now
            </button>
          </div>
        </header>

        <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {state.canSell ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="df-pill bg-emerald-50 text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Ready to sell
              </span>
              <IncomingOrders
                canTake={session.permissions.includes('order.take')}
                canManage={session.permissions.includes('settings.manage')}
                onTaken={(receiptNo) => {
                  setOrdersTaken((n) => n + 1);
                  setMessage(`Order ${receiptNo} made and sent to the kitchen. Find it under open orders.`);
                }}
              />
              <SoldOut canChange={session.permissions.includes('order.take')} online={state.online} onChanged={() => void refresh()} />
            </div>
          ) : (
            <div className="rounded-2xl bg-amber-50 p-5 text-amber-900">
              <p className="mb-1 font-bold">Selling is paused</p>
              {state.blocks.map((b) => (
                <p key={b}>{BLOCK_TEXT[b]}</p>
              ))}
            </div>
          )}
          {message && <Notice tone="blue">{message}</Notice>}
          {state.update.status === 'READY' && state.update.availableVersion && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-blue-50 p-4 text-blue-950">
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  DineFlow POS v{state.update.availableVersion} is downloaded{state.update.mandatory ? ' (required update)' : ''}.
                </p>
                <p className="text-sm text-blue-800">
                  {state.update.waitingFor === 'POSTPONED' && state.update.postponedUntil
                    ? `Postponed until ${shortTime(state.update.postponedUntil)}. Then it installs by itself when the till is free.`
                    : state.update.waitingFor
                      ? UPDATE_WAIT_TEXT[state.update.waitingFor]
                      : 'Installing now. The till restarts in about a minute.'}{' '}
                  Nothing is lost: a backup is taken first.
                </p>
                {state.update.releaseNotes && <p className="text-sm text-blue-800">{state.update.releaseNotes}</p>}
              </div>
              {session.permissions.includes('settings.manage') && (
                <div className="flex gap-2">
                  {state.update.canPostponeUntil && (
                    <button
                      type="button"
                      className="df-btn df-btn-outline h-10"
                      onClick={() => void act(() => window.dineflow.updates.postpone(), `Update postponed until ${shortTime(state.update.canPostponeUntil!)}`)}
                    >
                      Postpone
                    </button>
                  )}
                  <button
                    type="button"
                    className="df-btn df-btn-primary h-10"
                    onClick={() => {
                      if (window.confirm(`Install DineFlow POS v${state.update.availableVersion} now and restart this till? A backup is taken first.`)) {
                        void act(() => window.dineflow.updates.install(), 'Starting update...');
                      }
                    }}
                  >
                    Install now
                  </button>
                </div>
              )}
            </div>
          )}

          {page === 'kitchen' && <KitchenScreen standalone={false} />}
          {page === 'orders' &&
            (state.canSell ? <OrderScreen menuVersion={state.menuPulledAt} online={state.online} cardProvider={state.cardProvider} ordersTaken={ordersTaken} /> : <MenuBrowser version={state.menuPulledAt} />)}
          {page === 'settings' && <TillSettings state={state} canManage={session.permissions.includes('settings.manage')} message={message} act={act} />}
        </main>
      </div>

      {shiftOpen && <ShiftPanel currency={state.currencyCode ?? ''} onClose={() => setShiftOpen(false)} onChanged={() => void refresh()} />}
    </div>
  );
}

/** One sidebar entry. `to` switches page; `onClick` is for entries that open a dialog instead. */
function NavButton({
  page,
  setPage,
  to,
  label,
  icon: Icon,
  onClick,
}: {
  page: Page;
  setPage: (p: Page) => void;
  to?: Page;
  label: string;
  icon: ComponentType<{ size?: number }>;
  onClick?: () => void;
}) {
  const active = to !== undefined && page === to;
  return (
    <button
      type="button"
      onClick={onClick ?? (() => to && setPage(to))}
      title={label}
      className={cn(
        'relative flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition xl:h-12 xl:flex-row xl:justify-start xl:gap-3 xl:px-4 xl:text-sm',
        active ? 'bg-white/10 text-white' : 'hover:bg-white/5',
      )}
    >
      {active && <span className="absolute top-2 bottom-2 left-0 w-1 rounded-r bg-gold" />}
      <Icon size={19} />
      <span className="leading-tight">{label}</span>
    </button>
  );
}

/** Printer set-up (managers), auto-updates and this till's backups. */
function TillSettings({
  state,
  canManage,
  message,
  act,
}: {
  state: PosState;
  canManage: boolean;
  message: string | null;
  act: (work: () => Promise<{ ok: boolean; message?: string }>, done: string) => Promise<void>;
}) {
  const [backups, setBackups] = useState<BackupInfo[]>([]);

  useEffect(() => {
    let live = true;
    void window.dineflow.listBackups().then((rows) => {
      if (live) setBackups(rows);
    });
    return () => {
      live = false;
    };
  }, [message]);

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <h2 className="text-2xl font-bold">Till settings</h2>
      <section className="df-card p-6">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h3 className="text-lg font-bold">App updates</h3>
            <p className="text-sm text-gray-600">
              Installed: v{state.appVersion} · Status: {state.update.status.toLowerCase().replace(/_/g, ' ')}
              {state.update.checkedAt ? ` · Checked ${new Date(state.update.checkedAt).toLocaleString()}` : ''}
            </p>
            {state.update.error && <p className="mt-1 text-sm text-red-700">{state.update.error}</p>}
          </div>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              className="df-btn df-btn-outline h-9"
              onClick={() => void act(() => window.dineflow.updates.check(), 'Checked for updates')}
            >
              Check for updates
            </button>
            {canManage && state.update.status === 'READY' && state.update.availableVersion && (
              <button
                type="button"
                className="df-btn df-btn-primary h-9"
                onClick={() => {
                  if (window.confirm(`Install DineFlow POS v${state.update.availableVersion} and restart this till?`)) {
                    void act(() => window.dineflow.updates.install(), 'Starting update...');
                  }
                }}
              >
                Install v{state.update.availableVersion} & restart
              </button>
            )}
          </div>
        </div>
      </section>
      {canManage && <PrinterSettings />}
      {canManage && <CustomerDisplaySettings />}
      {canManage && <HubSettings />}
      <section className="df-card p-6">
        <h3 className="mb-3 text-lg font-bold">Backups on this till</h3>
        {backups.length === 0 && <p className="text-gray-500">None yet.</p>}
        <ul className="divide-y">
          {backups.map((b) => (
            <li key={b.file} className="flex items-center gap-4 py-2">
              <span>{new Date(b.createdAt).toLocaleString()}</span>
              <span className="text-sm text-gray-500">{Math.round(b.bytes / 1024)} KB</span>
              {canManage && (
                <button
                  type="button"
                  className="df-btn df-btn-danger ml-auto h-9"
                  onClick={() => {
                    if (window.confirm('Restore this backup? The till must reconnect before it can sell again.')) {
                      void act(() => window.dineflow.restoreBackup(b.file), 'Backup restored');
                    }
                  }}
                >
                  Restore
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

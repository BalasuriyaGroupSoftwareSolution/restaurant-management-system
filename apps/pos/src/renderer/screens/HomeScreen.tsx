import { useEffect, useState } from 'react';
import type { BackupInfo, PosState, SellBlock } from '../../shared/ipc-contract';
import { usePos } from '../store';
import { StatusBar } from './StatusBar';
import { MenuBrowser } from './MenuBrowser';
import { OrderScreen } from './OrderScreen';
import { ShiftPanel } from './ShiftPanel';
import { KitchenScreen } from './KitchenScreen';
import { PrinterSettings } from './PrinterSettings';

const BLOCK_TEXT: Record<SellBlock, string> = {
  NOT_PAIRED: 'This till is not paired.',
  DEVICE_REVOKED: 'This till was disabled.',
  CHECK_IN_OVERDUE: 'This till has not reached DineFlow Cloud for 72 hours. Connect it to the internet to sell again.',
  RESYNC_AFTER_RESTORE: 'A backup was restored. Connect to the internet so the till can catch up before selling.',
  NO_STAFF_DATA: 'Staff have not been downloaded yet.',
  MENU_NOT_LOADED: 'The menu has not been downloaded yet. Connect to the internet.',
  TAX_RULES_OUT_OF_DATE: 'DineFlow Cloud uses newer tax rules than this POS. Install the latest DineFlow POS update.',
};

/** The till's home: the order screen when selling is allowed, otherwise why it is paused. */
export function HomeScreen({ state }: { state: PosState }) {
  const refresh = usePos((s) => s.refresh);
  const session = state.session!;
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [kitchen, setKitchen] = useState(false);
  const canRestore = session.permissions.includes('settings.manage');

  useEffect(() => {
    let live = true;
    void window.dineflow.listBackups().then((rows) => {
      if (live) setBackups(rows);
    });
    return () => {
      live = false;
    };
  }, [message]);

  const act = async (work: () => Promise<{ ok: boolean; message?: string }>, done: string) => {
    const result = await work();
    setMessage(result.ok ? done : (result.message ?? 'Failed'));
    await refresh();
  };

  return (
    <div className="flex h-screen flex-col">
      <StatusBar state={state} />
      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="flex items-center gap-4">
          <h1 className="text-2xl font-bold">Hello, {session.displayName}</h1>
          <span className="rounded bg-slate-200 px-2 py-1 text-sm">{session.role}</span>
          <button type="button" className="ml-auto rounded-lg bg-slate-800 px-5 py-3 font-bold text-white" onClick={() => void act(async () => { await window.dineflow.signOut(); return { ok: true }; }, 'Signed out')}>
            Sign out
          </button>
        </div>

        {state.canSell ? (
          <div className="rounded-xl bg-emerald-50 p-2 text-emerald-900">Ready to sell.</div>
        ) : (
          <div className="rounded-xl bg-amber-50 p-6 text-amber-900">
            <p className="mb-2 font-bold">Selling is paused</p>
            {state.blocks.map((b) => (
              <p key={b}>{BLOCK_TEXT[b]}</p>
            ))}
          </div>
        )}

        <div className="flex gap-3">
          <button type="button" className="rounded-lg bg-white px-5 py-3 font-bold shadow" onClick={() => void act(() => window.dineflow.checkIn(), 'Connected to DineFlow Cloud')}>
            Connect now
          </button>
          <button type="button" className="rounded-lg bg-white px-5 py-3 font-bold shadow" onClick={() => void act(() => window.dineflow.backupNow(), 'Backup made')}>
            Back up now
          </button>
          <button type="button" className="rounded-lg bg-white px-5 py-3 font-bold shadow" onClick={() => setShiftOpen(true)}>
            Shift
          </button>
          <button type="button" className="rounded-lg bg-white px-5 py-3 font-bold shadow" onClick={() => setKitchen((k) => !k)}>
            {kitchen ? 'Back to orders' : 'Kitchen'}
          </button>
        </div>
        {message && <p>{message}</p>}

        {kitchen ? <KitchenScreen standalone={false} /> : state.canSell ? <OrderScreen menuVersion={state.menuPulledAt} online={state.online} cardProvider={state.cardProvider} /> : <MenuBrowser version={state.menuPulledAt} />}

        {shiftOpen && <ShiftPanel currency={state.currencyCode ?? ''} onClose={() => setShiftOpen(false)} onChanged={() => void refresh()} />}
        {canRestore && <PrinterSettings />}

        <details className="rounded-xl bg-white p-6 shadow">
          <summary className="cursor-pointer text-lg font-bold">Backups on this till</summary>
          {backups.length === 0 && <p className="text-slate-600">None yet.</p>}
          <ul className="divide-y">
            {backups.map((b) => (
              <li key={b.file} className="flex items-center gap-4 py-2">
                <span>{new Date(b.createdAt).toLocaleString()}</span>
                <span className="text-sm text-slate-500">{Math.round(b.bytes / 1024)} KB</span>
                {canRestore && (
                  <button
                    type="button"
                    className="ml-auto rounded bg-red-50 px-3 py-1 text-red-700"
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
        </details>
      </main>
    </div>
  );
}

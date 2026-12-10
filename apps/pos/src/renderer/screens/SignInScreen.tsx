import { useEffect, useState } from 'react';
import type { PosState, StaffTile } from '../../shared/ipc-contract';
import { usePos } from '../store';
import { StatusBar } from './StatusBar';
import { Notice, cn, initials } from '../ui';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];

/** Tap your name, then type your PIN. Works offline. */
export function SignInScreen({ state }: { state: PosState }) {
  const refresh = usePos((s) => s.refresh);
  const [staff, setStaff] = useState<StaffTile[]>([]);
  const [chosen, setChosen] = useState<StaffTile | null>(null);
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void window.dineflow.listStaff().then((rows) => {
      if (live) setStaff(rows);
    });
    return () => {
      live = false;
    };
  }, [state.lastCheckInAt]);

  const press = async (key: string) => {
    if (!chosen) return;
    if (key === '⌫') return setPin((p) => p.slice(0, -1));
    if (!key) return;
    const next = pin + key;
    setPin(next);
    if (next.length < 4) return;
    if (next.length === 4 || next.length === 8) {
      const result = await window.dineflow.signIn(chosen.id, next);
      if (result.ok) {
        setPin('');
        await refresh();
        return;
      }
      setPin('');
      if (result.reason === 'WRONG_PIN') setMessage(`Wrong PIN. ${result.attemptsLeft} tries left.`);
      else if (result.reason === 'LOCKED') setMessage(`Locked until ${new Date(result.lockedUntil).toLocaleTimeString()}. Ask a manager.`);
      else setMessage('This person has no PIN yet. A manager sets it in the dashboard.');
    }
  };

  return (
    <div className="flex h-screen flex-col bg-canvas">
      <StatusBar state={state} />
      <main className="flex min-h-0 flex-1 gap-8 p-8">
        <section className="flex-1 overflow-y-auto">
          <h1 className="mb-4 text-2xl font-bold">Who is signing in?</h1>
          {staff.length === 0 && <p className="text-gray-500">No staff yet. Connect to the internet so the till can download them.</p>}
          <div className="grid grid-cols-3 gap-3">
            {staff.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={!s.hasPin}
                onClick={() => {
                  setChosen(s);
                  setPin('');
                  setMessage(null);
                }}
                className={cn(
                  'flex items-center gap-3 rounded-2xl border p-4 text-left shadow-sm transition disabled:opacity-40',
                  chosen?.id === s.id ? 'border-ink bg-ink text-white' : 'border-gray-200/70 bg-white hover:border-gray-300',
                )}
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gold/90 font-bold text-ink">{initials(s.displayName)}</span>
                <span className="min-w-0">
                  <span className="block truncate text-lg font-bold">{s.displayName}</span>
                  <span className="block text-sm opacity-70">{s.role}</span>
                  {s.lockedUntil && <span className="block text-sm text-red-500">Locked</span>}
                </span>
              </button>
            ))}
          </div>
        </section>
        <section className="df-card h-fit w-96 p-6">
          <p className="mb-3 text-center text-sm font-semibold text-gray-500">{chosen ? `PIN for ${chosen.displayName}` : 'Tap your name first'}</p>
          <div className="mb-4 h-14 rounded-xl bg-canvas text-center text-4xl leading-[3.5rem] tracking-[0.5em]">
            {'•'.repeat(pin.length)}
          </div>
          <div className="grid grid-cols-3 gap-3">
            {KEYS.map((k, i) => (
              <button
                key={i}
                type="button"
                disabled={!chosen || !k}
                onClick={() => void press(k)}
                className="h-20 rounded-2xl border border-gray-200 bg-white text-3xl font-bold transition active:scale-95 active:bg-gray-100 disabled:opacity-30"
              >
                {k}
              </button>
            ))}
          </div>
          {message && (
            <div className="mt-4">
              <Notice tone="red">{message}</Notice>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

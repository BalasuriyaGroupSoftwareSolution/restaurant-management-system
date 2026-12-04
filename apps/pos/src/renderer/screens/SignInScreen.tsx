import { useEffect, useState } from 'react';
import type { PosState, StaffTile } from '../../shared/ipc-contract';
import { usePos } from '../store';
import { StatusBar } from './StatusBar';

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
    <div className="flex h-screen flex-col">
      <StatusBar state={state} />
      <main className="flex flex-1 gap-8 p-8">
        <section className="flex-1">
          <h1 className="mb-4 text-2xl font-bold">Who is signing in?</h1>
          {staff.length === 0 && <p className="text-slate-600">No staff yet. Connect to the internet so the till can download them.</p>}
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
                className={`rounded-xl p-5 text-left shadow ${chosen?.id === s.id ? 'bg-emerald-600 text-white' : 'bg-white'} disabled:opacity-40`}
              >
                <div className="text-lg font-bold">{s.displayName}</div>
                <div className="text-sm opacity-80">{s.role}</div>
                {s.lockedUntil && <div className="text-sm text-red-600">Locked</div>}
              </button>
            ))}
          </div>
        </section>
        <section className="w-80">
          <div className="mb-4 h-14 rounded-lg bg-white text-center text-4xl leading-[3.5rem] tracking-[0.5em]">
            {'•'.repeat(pin.length)}
          </div>
          <div className="grid grid-cols-3 gap-3">
            {KEYS.map((k, i) => (
              <button
                key={i}
                type="button"
                disabled={!chosen || !k}
                onClick={() => void press(k)}
                className="h-20 rounded-xl bg-white text-3xl font-bold shadow disabled:opacity-30"
              >
                {k}
              </button>
            ))}
          </div>
          {message && <p className="mt-4 text-red-600">{message}</p>}
        </section>
      </main>
    </div>
  );
}

import { useState, type FormEvent } from 'react';
import { usePos } from '../store';

/** First start: connect this till to a terminal created in the dashboard. */
export function PairingScreen() {
  const refresh = usePos((s) => s.refresh);
  const [apiUrl, setApiUrl] = useState('https://');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await window.dineflow.pair(apiUrl, code);
    setBusy(false);
    if (result.ok) await refresh();
    else setError(result.message);
  };

  return (
    <main className="mx-auto mt-24 max-w-md rounded-xl bg-white p-8 shadow">
      <h1 className="mb-2 text-2xl font-bold">Set up this till</h1>
      <p className="mb-6 text-slate-600">
        In the DineFlow dashboard, open Terminals, create this till and press <b>Get pairing code</b>. The code works
        for 15 minutes.
      </p>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 font-semibold">
          Cloud address
          <input className="rounded border p-3 font-normal" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Pairing code
          <input
            className="rounded border p-3 text-center font-mono text-2xl tracking-widest uppercase"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={9}
            autoFocus
            required
          />
        </label>
        {error && <p className="text-red-600">{error}</p>}
        <button type="submit" disabled={busy} className="rounded-lg bg-emerald-600 p-4 text-lg font-bold text-white disabled:opacity-50">
          {busy ? 'Connecting…' : 'Pair this till'}
        </button>
      </form>
    </main>
  );
}

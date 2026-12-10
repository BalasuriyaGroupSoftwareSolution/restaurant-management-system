import { useState, type FormEvent } from 'react';
import { usePos } from '../store';
import { CenterCard, Logo, Notice } from '../ui';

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
    <div className="min-h-screen bg-canvas p-4">
    <CenterCard>
      <div className="mb-6">
        <Logo dark={false} sub="Restaurant Suite" />
      </div>
      <h1 className="mb-2 text-2xl font-bold">Set up this till</h1>
      <p className="mb-6 text-gray-600">
        In the DineFlow dashboard, open Terminals, create this till and press <b>Get pairing code</b>. The code works
        for 15 minutes.
      </p>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <label className="df-label">
          Cloud address
          <input className="df-input" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} required />
        </label>
        <label className="df-label">
          Pairing code
          <input
            className="df-input h-14 text-center font-mono text-2xl tracking-widest uppercase"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={9}
            autoFocus
            required
          />
        </label>
        {error && <Notice tone="red">{error}</Notice>}
        <button type="submit" disabled={busy} className="df-btn df-btn-primary h-14 text-base">
          {busy ? 'Connecting…' : 'Pair this till'}
        </button>
      </form>
    </CenterCard>
    </div>
  );
}

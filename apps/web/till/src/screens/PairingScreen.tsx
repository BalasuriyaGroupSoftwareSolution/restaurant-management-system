import { useState, type FormEvent } from 'react';
import { usePos } from '../../../../pos/src/renderer/store';
import { CenterCard, Logo, Notice } from '../../../../pos/src/renderer/ui';

/** First start on a tablet. The website knows the cloud address, so only the code is needed. */
export function PairingScreen() {
  const refresh = usePos((s) => s.refresh);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await window.dineflow.pair(import.meta.env.VITE_BACKEND_API_URL as string, code);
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
          In the DineFlow dashboard, open <b>Tills</b>, press <b>Add till</b> and type its pairing code here. The code works for 15 minutes.
        </p>
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
          <label className="df-label">
            Pairing code
            <input
              className="df-input h-14 text-center font-mono text-2xl tracking-widest uppercase"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={9}
              autoComplete="off"
              autoFocus
              required
            />
          </label>
          {error && <Notice tone="red">{error}</Notice>}
          <button type="submit" disabled={busy} className="df-btn df-btn-primary h-14 text-base">
            {busy ? 'Connecting…' : 'Pair this till'}
          </button>
        </form>
        <p className="mt-4 text-sm text-gray-500">Use a new till for this device. Do not reuse the code of a till that is already working somewhere else.</p>
      </CenterCard>
    </div>
  );
}

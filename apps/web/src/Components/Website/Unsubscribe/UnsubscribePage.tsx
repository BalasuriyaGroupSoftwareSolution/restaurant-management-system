import { useEffect, useState } from 'react';
import { orderApi } from '../Ordering/ordering-api';
import '../Ordering/Ordering.scss';

/** The link at the bottom of a campaign email (#t=token). Opening it changes nothing; the button does. */
export function UnsubscribePage() {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('t') ?? '';
  const [info, setInfo] = useState<{ restaurant: string; subscribed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    orderApi<{ restaurant: string; subscribed: boolean }>(`/public/unsubscribe/${encodeURIComponent(token)}`)
      .then(setInfo)
      .catch(() => setError('This link is not valid.'));
  }, [token]);
  const stop = async () => {
    setBusy(true);
    try {
      await orderApi(`/public/unsubscribe/${encodeURIComponent(token)}`, { method: 'POST' });
      setInfo((i) => (i ? { ...i, subscribed: false } : i));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ord-page">
      <div className="ord-card ord-narrow">
        {error && <p>{error}</p>}
        {info && info.subscribed && (
          <>
            <h1>Stop offers from {info.restaurant}?</h1>
            <p className="ord-muted">You will not get marketing emails from {info.restaurant} any more. Receipts and order updates still arrive.</p>
            <button type="button" className="ord-btn ord-btn-primary ord-wide" disabled={busy} onClick={() => void stop()}>
              Stop these emails
            </button>
          </>
        )}
        {info && !info.subscribed && (
          <>
            <h1>Done</h1>
            <p className="ord-ok">{info.restaurant} will not send you offers any more. You can agree again at the restaurant at any time.</p>
          </>
        )}
      </div>
    </div>
  );
}

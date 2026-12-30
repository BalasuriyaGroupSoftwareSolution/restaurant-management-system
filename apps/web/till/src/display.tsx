import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { CustomerView } from '../../../pos/src/shared/customer-display';
import { CustomerDisplay } from '../../../pos/src/renderer/screens/CustomerScreen';
import { DISPLAY_CHANNEL, type BetweenDisplay } from './messages';
import './till.css';

/** A bill never stays on the screen for longer than this without hearing from the till. */
const LOST_AFTER_MS = 15_000;
const POLL_MS = 1_000;

type Listen = (on: { view: (v: CustomerView) => void; unknown: () => void }) => () => void;

/** This till's own browser: straight from the till, no internet needed. */
const fromTill: Listen = (on) => {
  const channel = new BroadcastChannel(DISPLAY_CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<BetweenDisplay>) => data.type === 'view' && on.view(data.view);
  const ask = () => channel.postMessage({ type: 'hello' } satisfies BetweenDisplay);
  ask();
  const timer = setInterval(ask, 3_000);
  return () => {
    clearInterval(timer);
    channel.close();
  };
};

/** Another phone or tablet: through DineFlow Cloud, with the key in this page's link. */
const fromCloud =
  (token: string): Listen =>
  (on) => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      let wait = POLL_MS;
      try {
        const r = await fetch(`${import.meta.env.VITE_BACKEND_API_URL as string}/customer-display/view`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(10_000) });
        if (!live) return;
        if (r.ok) on.view((await r.json()) as CustomerView);
        else {
          if (r.status === 401) on.unknown();
          wait = 10_000;
        }
      } catch {
        wait = 3_000;
      }
      if (live) timer = setTimeout(() => void ask(), wait);
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  };

function Display({ listen }: { listen: Listen }) {
  const [view, setView] = useState<CustomerView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let heard = Date.now();
    const stop = listen({
      view: (v) => {
        heard = Date.now();
        setProblem(null);
        // The same bill again must not scroll or redraw.
        setView((old) => (JSON.stringify(old) === JSON.stringify(v) ? old : v));
      },
      unknown: () => {
        heard = Date.now();
        setView(null);
        setProblem('This screen is not connected. On the till, open Till settings, then Customer display, and scan the code with this device.');
      },
    });
    const watch = setInterval(() => {
      if (Date.now() - heard < LOST_AFTER_MS) return;
      setView((v) => (v && v.kind !== 'IDLE' ? { kind: 'IDLE', businessName: v.businessName, branchName: v.branchName } : v));
      setProblem((p) => p ?? 'Waiting for the till…');
    }, 1_000);
    return () => {
      stop();
      clearInterval(watch);
    };
  }, [listen]);

  return (
    <>
      <CustomerDisplay view={view ?? { kind: 'IDLE', businessName: null, branchName: null }} />
      {problem && (
        <p role="status" className="fixed inset-x-0 bottom-0 bg-black/60 p-3 text-center text-sm text-gray-200">
          {problem}
        </p>
      )}
    </>
  );
}

/** Keeps the screen from going dark. Browsers drop this whenever the page is hidden. */
const stayAwake = () => void navigator.wakeLock?.request('screen').catch(() => undefined);
stayAwake();
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && stayAwake());
document.addEventListener('click', () => {
  stayAwake();
  void document.documentElement.requestFullscreen?.().catch(() => undefined);
});
// A new code scanned on a device that is already showing the old link.
window.addEventListener('hashchange', () => window.location.reload());

const token = window.location.hash.slice(1);
const listen = token ? fromCloud(token) : fromTill;
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Display listen={listen} />
  </StrictMode>,
);

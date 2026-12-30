import { useEffect, useState } from 'react';
import type { CustomerDisplayStatus } from '../../shared/customer-display';

/** Manager only: the screen facing the customer on this till's second monitor. */
export function CustomerDisplaySettings() {
  const [status, setStatus] = useState<CustomerDisplayStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Asked again every few seconds, so a monitor plugged in now appears here.
  useEffect(() => {
    let live = true;
    const load = () => void window.dineflow.customerDisplay.status().then((s) => live && setStatus(s));
    load();
    const timer = setInterval(load, 3000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  if (!status) return null;
  const { config, screens, showingOn } = status;
  const others = screens.filter((s) => !s.till);
  const save = async (next: CustomerDisplayStatus['config']) => {
    const r = await window.dineflow.customerDisplay.set(next);
    setMessage(r.ok ? null : r.message);
    setStatus(await window.dineflow.customerDisplay.status());
  };
  const shown = screens.find((s) => s.id === showingOn);

  return (
    <section className="df-card p-6">
      <h3 className="text-lg font-bold">Customer display</h3>
      <p className="text-sm text-gray-600">A second monitor facing the customer. It shows the items, the total to pay and the change.</p>
      <div className="flex flex-wrap items-end gap-3 pt-3">
        <label className="flex h-11 items-center gap-2 font-semibold">
          <input type="checkbox" className="h-5 w-5" checked={config.enabled} onChange={(e) => void save({ ...config, enabled: e.target.checked })} />
          Use a customer display
        </label>
        {config.enabled && (
          <label className="df-label">
            Monitor
            <select aria-label="Customer monitor" className="df-input w-auto" value={config.displayId ?? ''} onChange={(e) => void save({ ...config, displayId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Automatic</option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} ({s.width} × {s.height})
                </option>
              ))}
              {config.displayId !== null && !others.some((s) => s.id === config.displayId) && <option value={config.displayId}>Chosen monitor (not available)</option>}
            </select>
          </label>
        )}
        <button type="button" className="df-btn df-btn-light h-11" onClick={() => void window.dineflow.customerDisplay.preview()}>
          Preview in a window
        </button>
      </div>
      {config.enabled && (
        <p className="pt-2 text-sm text-gray-600" data-testid="customer-display-status">
          {shown
            ? `Showing on ${shown.label}.`
            : others.length === 0
              ? 'No second monitor found. Connect one and set Windows to "Extend these displays" (Windows key + P). The display then opens by itself.'
              : 'Not showing. Choose another monitor: the display never covers the till.'}
        </p>
      )}
      {message && (
        <p role="alert" className="pt-2 text-sm text-red-700">
          {message}
        </p>
      )}
    </section>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Wifi } from 'lucide-react';
import type { HubStatus } from '../../shared/ipc-contract';
import { Notice } from '../ui';

/**
 * Kitchen screens on Wi-Fi (branch hub): a manager turns it on, opens the
 * address on a tablet or TV in the kitchen, and types in a code from here.
 */
export function HubSettings() {
  const [status, setStatus] = useState<HubStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);

  const load = useCallback(() => {
    void window.dineflow.hub.status().then(setStatus);
  }, []);
  useEffect(load, [load]);

  if (!status) return null;
  const address = (ip: string) => `http://${ip}:${status.port}/kds`;
  const run = async (work: () => Promise<{ ok: boolean; message?: string }>) => {
    const r = await work();
    setMessage(r.ok ? null : (r.message ?? 'Failed'));
    load();
  };

  return (
    <section className="df-card p-6" data-testid="hub-settings">
      <div className="flex flex-wrap items-center gap-3">
        <Wifi size={20} />
        <div>
          <h3 className="text-lg font-bold">Kitchen screens on Wi-Fi</h3>
          <p className="text-sm text-gray-600">Tablets or TVs in the kitchen show and bump tickets from this till over the shop network. Keep the shop Wi-Fi private.</p>
        </div>
        <label className="ml-auto flex items-center gap-2 font-semibold">
          <input type="checkbox" aria-label="Kitchen screens on Wi-Fi" checked={status.enabled} onChange={(e) => void run(() => window.dineflow.hub.set(e.target.checked, status.port))} />
          {status.enabled ? (status.running ? 'On' : 'Not running') : 'Off'}
        </label>
      </div>
      {message && <Notice tone="red">{message}</Notice>}
      {status.enabled && status.error && !status.running && <Notice tone="red">Could not start: {status.error}</Notice>}
      {status.running && (
        <div className="mt-4 space-y-3">
          <p>
            On the kitchen screen, open{' '}
            {status.addresses.length ? (
              status.addresses.map((ip, i) => (
                <span key={ip}>
                  {i > 0 && ' or '}
                  <strong className="font-mono">{address(ip)}</strong>
                </span>
              ))
            ) : (
              <strong>this till&apos;s network address on port {status.port}</strong>
            )}{' '}
            and type in a code.
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="df-btn df-btn-primary h-10"
              onClick={() =>
                void window.dineflow.hub.pairingCode().then((r) => {
                  if (r.ok) setCode({ code: r.code, expiresAt: r.expiresAt });
                  else setMessage(r.message);
                })
              }
            >
              Show code
            </button>
            {code && (
              <span className="text-lg">
                Code <strong className="font-mono text-3xl tracking-widest" data-testid="hub-code">{code.code}</strong> until {new Date(code.expiresAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
          <h4 className="font-bold">Connected screens</h4>
          {status.devices.length === 0 ? (
            <p className="text-gray-500">None yet.</p>
          ) : (
            <ul className="divide-y">
              {status.devices.map((d) => (
                <li key={d.id} className="flex items-center gap-4 py-2">
                  <span className="font-semibold">{d.name}</span>
                  <span className="text-sm text-gray-500">{d.lastSeenAt ? `Last seen ${new Date(d.lastSeenAt).toLocaleString()}` : 'Not seen yet'}</span>
                  <button type="button" className="df-btn df-btn-danger ml-auto h-9" onClick={() => window.confirm(`Disconnect ${d.name}?`) && void run(() => window.dineflow.hub.remove(d.id))}>
                    Disconnect
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

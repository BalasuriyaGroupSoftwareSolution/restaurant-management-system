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
  const [connect, setConnect] = useState({ address: '', code: '' });

  const load = useCallback(() => {
    void window.dineflow.hub.status().then(setStatus);
  }, []);
  useEffect(load, [load]);
  // Keep "last sent" and the tills sending here fresh while the screen is open.
  useEffect(() => {
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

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
          <h3 className="text-lg font-bold">Screens on Wi-Fi</h3>
          <p className="text-sm text-gray-600">Kitchen screens and a customer display on other tablets or TVs, over the shop network. No internet needed. Keep the shop Wi-Fi private.</p>
        </div>
        <label className="ml-auto flex items-center gap-2 font-semibold">
          <input type="checkbox" aria-label="Screens on Wi-Fi" checked={status.enabled} onChange={(e) => void run(() => window.dineflow.hub.set(e.target.checked, status.port))} />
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
            and type in a code. For a customer display, open the same address with <strong className="font-mono">/customer</strong> at the end instead of <strong className="font-mono">/kds</strong>.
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
          <p className="text-sm text-gray-600">Other tills in this branch can send their kitchen tickets here too: on the other till, under Send tickets to another till, type this till&apos;s address and a code.</p>
          <h4 className="font-bold">Connected screens and tills</h4>
          {status.devices.length === 0 ? (
            <p className="text-gray-500">None yet.</p>
          ) : (
            <ul className="divide-y">
              {status.devices.map((d) => (
                <li key={d.id} className="flex items-center gap-4 py-2">
                  <span className="font-semibold">{d.name}</span>
                  <span className="text-sm">{d.kind === 'TILL' ? (status.sending.includes(d.id) ? 'Till, sending tickets' : 'Till, not sending now') : d.kind === 'DISPLAY' ? 'Customer display' : 'Kitchen screen'}</span>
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
      <div className="mt-6 border-t pt-4" data-testid="hub-cloud">
        <label className="flex items-center gap-3 font-bold">
          <input type="checkbox" aria-label="Kitchen screens through DineFlow Cloud" checked={status.cloud.enabled} onChange={(e) => void run(() => window.dineflow.hub.setCloud(e.target.checked))} />
          Also send tickets through DineFlow Cloud
        </label>
        <p className="text-sm text-gray-600">
          A backup for when the shop Wi-Fi or the hub till is down but the internet works: kitchen screens added in the DineFlow website (Kitchen, Screens) show this till&apos;s tickets.
        </p>
        {status.cloud.enabled && (
          <p className="text-sm">
            {status.cloud.error ? (
              <span className="text-red-700">Not reaching DineFlow Cloud: {status.cloud.error}</span>
            ) : status.cloud.lastOkAt ? (
              <span className="text-gray-600">Last sent {new Date(status.cloud.lastOkAt).toLocaleTimeString('en-GB')}</span>
            ) : null}
          </p>
        )}
      </div>
      <div className="mt-6 border-t pt-4" data-testid="hub-forward">
        <h4 className="font-bold">Send tickets to another till</h4>
        {status.forward ? (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span>
              Sending this till&apos;s kitchen tickets to <strong className="font-mono">{status.forward.url}</strong>.{' '}
              {status.forward.error ? (
                <span className="text-red-700">Not reaching it: {status.forward.error}. Kitchen printers on this till still work.</span>
              ) : status.forward.lastOkAt ? (
                <span className="text-gray-600">Last sent {new Date(status.forward.lastOkAt).toLocaleTimeString('en-GB')}</span>
              ) : null}
            </span>
            <button type="button" className="df-btn df-btn-danger ml-auto h-9" onClick={() => window.confirm('Stop sending tickets to the hub till?') && void run(() => window.dineflow.hub.disconnect())}>
              Stop sending
            </button>
          </div>
        ) : (
          <>
            <p className="text-sm text-gray-600">If kitchen screens are connected to another till, send this till&apos;s tickets there. On that till, show a code; type its address and the code here.</p>
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <label className="flex flex-col text-sm font-semibold">
                Hub till address
                <input className="df-input h-10" aria-label="Hub till address" placeholder="192.168.1.20:7420" value={connect.address} onChange={(e) => setConnect({ ...connect, address: e.target.value })} />
              </label>
              <label className="flex flex-col text-sm font-semibold">
                Code
                <input className="df-input h-10 w-28 font-mono" aria-label="Hub code" inputMode="numeric" maxLength={6} value={connect.code} onChange={(e) => setConnect({ ...connect, code: e.target.value.replace(/\D/g, '') })} />
              </label>
              <button
                type="button"
                className="df-btn df-btn-primary h-10"
                disabled={!connect.address.trim() || connect.code.length !== 6}
                onClick={() => void run(() => window.dineflow.hub.connect(connect.address, connect.code)).then(() => setConnect({ address: '', code: '' }))}
              >
                Connect
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

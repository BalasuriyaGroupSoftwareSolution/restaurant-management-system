import { useEffect, useState } from 'react';
import type { PrinterConfig } from '../../shared/printer';

/** Manager only: where this till prints receipts. */
export function PrinterSettings() {
  const [config, setConfig] = useState<PrinterConfig>({ type: 'NONE' });
  const [system, setSystem] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void window.dineflow.printer.get().then((c) => live && setConfig(c));
    void window.dineflow.printer.listSystem().then((p) => live && setSystem(p));
    return () => {
      live = false;
    };
  }, []);

  const field = 'rounded border p-2';
  return (
    <details className="rounded-xl bg-white p-6 shadow">
      <summary className="cursor-pointer text-lg font-bold">Receipt printer</summary>
      <div className="flex flex-wrap items-end gap-3 pt-3">
        <label className="flex flex-col text-sm">
          Printer type
          <select
            aria-label="Printer type"
            className={field}
            value={config.type}
            onChange={(e) => {
              const type = e.target.value as PrinterConfig['type'];
              setConfig(
                type === 'NETWORK'
                  ? { type, host: '', port: 9100, columns: 48 }
                  : type === 'SYSTEM'
                    ? { type, deviceName: system[0] ?? '', widthMm: 80 }
                    : { type: 'NONE' },
              );
            }}
          >
            <option value="NONE">No printer</option>
            <option value="NETWORK">Network thermal printer (ESC/POS)</option>
            <option value="SYSTEM">Windows printer (USB, or Sinhala/Tamil menus)</option>
          </select>
        </label>
        {config.type === 'NETWORK' && (
          <>
            <label className="flex flex-col text-sm">
              IP address
              <input aria-label="Printer IP" className={field} value={config.host} onChange={(e) => setConfig({ ...config, host: e.target.value })} />
            </label>
            <label className="flex flex-col text-sm">
              Port
              <input aria-label="Printer port" className={`${field} w-24`} inputMode="numeric" value={config.port} onChange={(e) => setConfig({ ...config, port: Number(e.target.value) || 0 })} />
            </label>
            <label className="flex flex-col text-sm">
              Paper
              <select className={field} value={config.columns} onChange={(e) => setConfig({ ...config, columns: Number(e.target.value) as 32 | 48 })}>
                <option value={48}>80 mm</option>
                <option value={32}>58 mm</option>
              </select>
            </label>
          </>
        )}
        {config.type === 'SYSTEM' && (
          <>
            <label className="flex flex-col text-sm">
              Windows printer
              <select className={field} value={config.deviceName} onChange={(e) => setConfig({ ...config, deviceName: e.target.value })}>
                {system.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col text-sm">
              Paper
              <select className={field} value={config.widthMm} onChange={(e) => setConfig({ ...config, widthMm: Number(e.target.value) as 58 | 80 })}>
                <option value={80}>80 mm</option>
                <option value={58}>58 mm</option>
              </select>
            </label>
          </>
        )}
        <button type="button" className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white" onClick={() => void window.dineflow.printer.set(config).then((r) => setMessage(r.ok ? 'Saved' : r.message))}>
          Save
        </button>
        <button type="button" className="rounded-lg bg-slate-100 px-4 py-2 font-bold" onClick={() => void window.dineflow.printer.test().then((r) => setMessage(r.ok ? 'Test page sent' : r.message))}>
          Print test
        </button>
      </div>
      {message && <p className="pt-2">{message}</p>}
      <KitchenPrinters />
    </details>
  );
}

/** Kitchen ticket printers, one per kitchen station. MAIN is used for stations with none of their own. */
function KitchenPrinters() {
  const [printers, setPrinters] = useState<Record<string, PrinterConfig>>({});
  const [station, setStation] = useState('MAIN');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('9100');
  const [message, setMessage] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void window.dineflow.kitchen.printers().then((p) => live && setPrinters(p));
    return () => {
      live = false;
    };
  }, [tick]);
  const save = (config: PrinterConfig) =>
    void window.dineflow.kitchen.setPrinter(station, config).then((r) => {
      setMessage(r.ok ? 'Saved' : r.message);
      setTick((t) => t + 1);
    });
  return (
    <div className="mt-4 border-t pt-3">
      <h3 className="font-bold">Kitchen ticket printers</h3>
      <ul className="text-sm">
        {Object.entries(printers).map(([name, c]) => (
          <li key={name}>
            {name}: {c.type === 'NETWORK' ? `${c.host}:${c.port}` : c.type === 'SYSTEM' ? c.deviceName : 'no printer (screen only)'}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2 pt-2">
        <label className="flex flex-col text-sm">
          Station
          <input aria-label="Kitchen station" className="rounded border p-2" value={station} onChange={(e) => setStation(e.target.value)} />
        </label>
        <label className="flex flex-col text-sm">
          Printer IP
          <input aria-label="Kitchen printer IP" className="rounded border p-2" value={host} onChange={(e) => setHost(e.target.value)} />
        </label>
        <label className="flex flex-col text-sm">
          Port
          <input aria-label="Kitchen printer port" className="w-24 rounded border p-2" value={port} onChange={(e) => setPort(e.target.value)} />
        </label>
        <button type="button" className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white" onClick={() => save({ type: 'NETWORK', host, port: Number(port) || 0, columns: 48 })}>
          Save printer
        </button>
        <button type="button" className="rounded-lg bg-slate-100 px-4 py-2 font-bold" onClick={() => save({ type: 'NONE' })}>
          Screen only
        </button>
      </div>
      {message && <p className="pt-2">{message}</p>}
    </div>
  );
}

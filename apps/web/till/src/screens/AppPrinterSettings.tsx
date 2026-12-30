import { useCallback, useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import type { PrinterConfig } from '../../../../pos/src/shared/printer';
import { Notice } from '../../../../pos/src/renderer/ui';
import { callDevice, deviceInfo } from '../device';
import type { DevicePrinter } from '../messages';

/** The receipt printer, or a kitchen station. */
type Place = { station: string | null; label: string; hint: string };
const NETWORK = 'network';
const MAIN = 'MAIN';
type Choice = PrinterConfig | { type: 'SAME_AS_MAIN' };
const MAIN_LABEL = 'Kitchen';
const SAME: Choice = { type: 'SAME_AS_MAIN' };

/** Printers for the Android till app: straight to the printer, with no print window. */
export function AppPrinterSettings() {
  const [places, setPlaces] = useState<Place[]>([]);
  const [saved, setSaved] = useState<Record<string, PrinterConfig>>({});
  const [found, setFound] = useState<DevicePrinter[]>([]);
  const [onNetwork, setOnNetwork] = useState<string[]>([]);
  const [looking, setLooking] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const tell = (r: { ok: boolean; message?: string }, good: string) => setMessage(r.ok ? { text: good, bad: false } : { text: r.message ?? 'Failed', bad: true });

  const load = useCallback(async () => {
    const [receipt, kitchen, stations, menu] = await Promise.all([window.dineflow.printer.get(), window.dineflow.kitchen.printers(), window.dineflow.kitchen.stations(), window.dineflow.getMenu()]);
    const names = new Map(stations.map((s) => [s.code, s.name]));
    const codes = new Set([...names.keys(), ...(menu?.products ?? []).map((p) => p.kitchenStation || MAIN), ...Object.keys(kitchen)]);
    codes.delete(MAIN);
    setPlaces([
      { station: null, label: 'Receipts', hint: 'The cash drawer plugs into this printer and opens when cash is taken.' },
      { station: MAIN, label: names.get(MAIN) ?? MAIN_LABEL, hint: 'Kitchen tickets, and those of any station below without a printer of its own.' },
      ...[...codes].sort().map((code) => ({ station: code, label: names.get(code) ?? code, hint: '' })),
    ]);
    setSaved({ '': receipt, ...kitchen });
  }, []);

  useEffect(() => {
    const first = setTimeout(() => {
      void load();
      // Printers the tablet already knows; this never asks for a permission.
      void callDevice<DevicePrinter[]>('printers', { ask: false }).then(setFound, () => undefined);
    }, 0);
    return () => clearTimeout(first);
  }, [load]);

  const look = async () => {
    setLooking(true);
    setMessage(null);
    try {
      const [near, network] = await Promise.all([callDevice<DevicePrinter[]>('printers', { ask: true }), callDevice<string[]>('find-network-printers')]);
      setFound(near);
      setOnNetwork(network);
      const n = near.length + network.length;
      setMessage(n ? { text: `Found ${n} printer${n === 1 ? '' : 's'}. Choose where each one prints.`, bad: false } : { text: 'No printer found. Check that it is switched on and on the same Wi-Fi as this tablet, or pair it in the tablet’s Bluetooth settings first.', bad: true });
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), bad: true });
    }
    setLooking(false);
  };

  const save = async (place: Place, config: Choice) => {
    const r = place.station === null ? await window.dineflow.printer.set(config as PrinterConfig) : await window.dineflow.kitchen.setPrinter(place.station, config);
    tell(r, `${place.label}: saved`);
    if (r.ok) await load();
  };
  const test = async (place: Place) => tell(await window.dineflow.printer.test(place.station ?? undefined), `${place.label}: test page sent`);

  return (
    <section className="df-card p-6" data-testid="app-printing">
      <div className="flex flex-wrap items-center gap-3">
        <Printer size={20} />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold">Printers</h3>
          <p className="text-sm text-gray-600">Receipts and kitchen tickets print by themselves. Use thermal printers that understand ESC/POS, on the shop network, Bluetooth or USB.</p>
        </div>
        <button type="button" className="df-btn df-btn-dark h-11" disabled={looking} onClick={() => void look()}>
          {looking ? 'Looking…' : 'Find printers'}
        </button>
      </div>
      {message && <Notice tone={message.bad ? 'red' : 'blue'}>{message.text}</Notice>}
      <ul className="divide-y pt-2">
        {places.map((p) => (
          <PrinterRow key={p.station ?? ''} place={p} saved={saved[p.station ?? ''] ?? (p.station && p.station !== MAIN ? SAME : { type: 'NONE' })} found={found} onNetwork={onNetwork} onSave={(c) => void save(p, c)} onTest={() => void test(p)} />
        ))}
      </ul>
    </section>
  );
}

function PrinterRow({ place, saved, found, onNetwork, onSave, onTest }: { place: Place; saved: Choice; found: DevicePrinter[]; onNetwork: string[]; onSave: (c: Choice) => void; onTest: () => void }) {
  /** A network address being typed, before it is saved. */
  const [typing, setTyping] = useState<string | null>(null);
  const columns = saved.type === 'NETWORK' || saved.type === 'DEVICE' ? saved.columns : 48;
  const devices = saved.type === 'DEVICE' && !found.some((f) => f.id === saved.id) ? [{ id: saved.id, name: `${saved.name} (not connected)` }, ...found] : found;
  const addresses = [...new Set([...(saved.type === 'NETWORK' ? [address(saved)] : []), ...onNetwork])];
  const value = typing !== null ? NETWORK : saved.type === 'NETWORK' ? `net:${address(saved)}` : saved.type === 'DEVICE' ? saved.id : saved.type === 'SAME_AS_MAIN' ? SAME.type : '';
  const none = place.station === null ? 'Do not print' : 'Kitchen screen only';

  const network = (text: string): PrinterConfig => {
    const [host = '', port = '9100'] = text.trim().split(':');
    return { type: 'NETWORK', host, port: Number(port) || 0, columns };
  };
  const choose = (to: string) => {
    if (to === NETWORK) return setTyping('');
    setTyping(null);
    if (to === SAME.type) return onSave(SAME);
    if (to.startsWith('net:')) return onSave(network(to.slice(4)));
    const device = devices.find((d) => d.id === to);
    onSave(device ? { type: 'DEVICE', id: device.id, name: device.name, columns } : { type: 'NONE' });
  };

  return (
    <li className="flex flex-wrap items-end gap-3 py-3" data-testid={`printer-${place.station ?? 'receipt'}`}>
      <label className="df-label min-w-64 flex-1">
        {place.label}
        <select aria-label={`${place.label} printer`} className="df-input" value={value} onChange={(e) => choose(e.target.value)}>
          {place.station !== null && place.station !== MAIN && <option value={SAME.type}>Same printer as {MAIN_LABEL}</option>}
          <option value="">{none}</option>
          {devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.id.startsWith('usb:') ? 'USB' : 'Bluetooth'})
            </option>
          ))}
          {addresses.map((a) => (
            <option key={a} value={`net:${a}`}>
              Network printer {a}
            </option>
          ))}
          <option value={NETWORK}>Network printer, type its address…</option>
        </select>
      </label>
      {typing !== null && (
        <>
          <label className="df-label">
            IP address
            <input aria-label={`${place.label} printer address`} className="df-input w-44" inputMode="decimal" placeholder="192.168.1.50" value={typing} onChange={(e) => setTyping(e.target.value)} />
          </label>
          <button
            type="button"
            className="df-btn df-btn-dark h-11"
            disabled={!typing.trim()}
            onClick={() => {
              onSave(network(typing));
              setTyping(null);
            }}
          >
            Save
          </button>
        </>
      )}
      {(saved.type === 'NETWORK' || saved.type === 'DEVICE') && typing === null && (
        <>
          <label className="df-label">
            Paper
            <select aria-label={`${place.label} paper`} className="df-input w-auto" value={columns} onChange={(e) => onSave({ ...saved, columns: Number(e.target.value) as 32 | 48 })}>
              <option value={48}>80 mm</option>
              <option value={32}>58 mm</option>
            </select>
          </label>
          <button type="button" className="df-btn df-btn-light h-11" onClick={onTest}>
            Print test
          </button>
        </>
      )}
      {place.hint && <p className="w-full text-sm text-gray-500">{place.hint}</p>}
    </li>
  );
}

const address = (c: Extract<PrinterConfig, { type: 'NETWORK' }>) => (c.port === 9100 ? c.host : `${c.host}:${c.port}`);

/** The app itself: its version, and keeping the tablet on the till. */
export function ThisApp() {
  const info = deviceInfo()!;
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void callDevice<boolean>('locked').then((l) => live && setLocked(l), () => undefined);
    return () => {
      live = false;
    };
  }, []);
  const lock = (on: boolean) => void callDevice<boolean>('lock', { on }).then(setLocked, (e: Error) => setMessage(e.message));
  return (
    <section className="df-card p-6" data-testid="this-app">
      <h3 className="mb-1 text-lg font-bold">This tablet</h3>
      <p className="text-sm text-gray-600">
        DineFlow till app {info.version} on {info.model}. Sales are saved on this tablet first, then sent to DineFlow Cloud. Never clear the app&apos;s data or remove the app while changes are waiting to upload.
      </p>
      <label className="flex items-center gap-2 pt-3 font-semibold">
        <input type="checkbox" checked={locked} onChange={(e) => lock(e.target.checked)} />
        Keep this tablet on the till
      </label>
      <p className="text-sm text-gray-600">Staff cannot leave for other apps. Android asks you to confirm. To stop, untick this.</p>
      {message && <Notice tone="red">{message}</Notice>}
    </section>
  );
}

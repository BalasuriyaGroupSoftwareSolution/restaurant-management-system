import { useEffect, useState } from 'react';
import type { PrinterConfig } from '../../../../pos/src/shared/printer';
import { THIS_DEVICE } from '../messages';
import { deviceInfo } from '../device';
import { AppPrinterSettings, ThisApp } from './AppPrinterSettings';
import { ThisDevice } from './ThisDevice';

type Paper = 58 | 80;
const paperOf = (c: PrinterConfig | undefined): Paper | null => (c?.type === 'SYSTEM' ? c.widthMm : null);
const config = (paper: Paper | null): PrinterConfig => (paper ? { type: 'SYSTEM', deviceName: THIS_DEVICE, widthMm: paper } : { type: 'NONE' });

export function PrinterSettings() {
  if (!deviceInfo()) return <BrowserPrinting />;
  return (
    <>
      <ThisApp />
      <AppPrinterSettings />
    </>
  );
}

/** Printing from a browser: receipts and kitchen tickets through the device's own print window. */
function BrowserPrinting() {
  const [receipt, setReceipt] = useState<Paper | null>(null);
  const [kitchen, setKitchen] = useState<Paper | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void window.dineflow.printer.get().then((c) => live && setReceipt(paperOf(c)));
    void window.dineflow.kitchen.printers().then((p) => live && setKitchen(paperOf(p.MAIN)));
    return () => {
      live = false;
    };
  }, []);

  const save = async (kind: 'receipt' | 'kitchen', paper: Paper | null) => {
    const result = kind === 'receipt' ? await window.dineflow.printer.set(config(paper)) : await window.dineflow.kitchen.setPrinter('MAIN', config(paper));
    if (result.ok) (kind === 'receipt' ? setReceipt : setKitchen)(paper);
    setMessage(result.ok ? 'Saved' : result.message);
  };

  return (
    <>
      <ThisDevice />
      <section className="df-card p-6" data-testid="tablet-printing">
        <h3 className="text-lg font-bold">Printing</h3>
        <p className="text-sm text-gray-600">
          Receipts open this device&apos;s print window, where you choose the printer. The printer must first be set up on the device itself (AirPrint on an iPad, a print service on Android). With the DineFlow till app for Android, receipts and kitchen tickets print by themselves.
        </p>
        <div className="flex flex-wrap items-end gap-3 pt-3">
          <PaperChoice label="Receipts" value={receipt} onChange={(p) => void save('receipt', p)} none="Do not print" />
          <PaperChoice label="Kitchen tickets" value={kitchen} onChange={(p) => void save('kitchen', p)} none="Kitchen screen only" />
          <button type="button" className="df-btn df-btn-light h-11" onClick={() => void window.dineflow.printer.test().then((r) => setMessage(r.ok ? 'Test page sent' : r.message))}>
            Print test
          </button>
        </div>
        {message && (
          <p role="status" className="pt-2 text-sm text-gray-600">
            {message}
          </p>
        )}
      </section>
    </>
  );
}

function PaperChoice({ label, value, onChange, none }: { label: string; value: Paper | null; onChange: (p: Paper | null) => void; none: string }) {
  return (
    <label className="df-label">
      {label}
      <select className="df-input w-auto" value={value ?? ''} onChange={(e) => onChange(e.target.value ? (Number(e.target.value) as Paper) : null)}>
        <option value="">{none}</option>
        <option value="80">80 mm paper</option>
        <option value="58">58 mm paper</option>
      </select>
    </label>
  );
}

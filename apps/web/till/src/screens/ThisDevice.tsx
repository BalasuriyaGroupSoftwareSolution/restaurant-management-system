import { useEffect, useState } from 'react';
import { Notice } from '../../../../pos/src/renderer/ui';

/** Whether this browser promises to keep the till's saved sales, and how to make it promise. */
export function ThisDevice() {
  const [kept, setKept] = useState<boolean | null>(null);
  const installed = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

  useEffect(() => {
    let live = true;
    void (navigator.storage?.persisted?.() ?? Promise.resolve(false)).then((k) => live && setKept(k));
    return () => {
      live = false;
    };
  }, []);

  if (kept === null) return null;
  return (
    <section className="df-card p-6" data-testid="this-device">
      <h3 className="mb-2 text-lg font-bold">This device</h3>
      {kept || installed ? (
        <p className="text-sm text-gray-600">Sales are saved on this device first, then sent to DineFlow Cloud. Never clear this browser&apos;s data while changes are waiting to upload.</p>
      ) : (
        <Notice>
          Add the till to the Home Screen: open the browser menu (or Share on an iPad), choose <b>Add to Home Screen</b>, and always open the till from there. Otherwise the browser may clear
          sales that have not uploaded yet.
        </Notice>
      )}
    </section>
  );
}

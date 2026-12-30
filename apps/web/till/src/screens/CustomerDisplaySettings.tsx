import { useCallback, useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Notice } from '../../../../pos/src/renderer/ui';
import { deviceInfo, secondScreenOn, showSecondScreen } from '../device';
import { TabletChannel, type LinkedDisplay } from '../messages';
import { invoke } from '../till-link';

/** Manager only: the screen facing the customer, for a till in a browser. */
export function CustomerDisplaySettings() {
  const [display, setDisplay] = useState<LinkedDisplay | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(() => void (invoke(TabletChannel.DISPLAY_GET) as Promise<LinkedDisplay>).then(setDisplay), []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 3_000);
    return () => clearInterval(timer);
  }, [load]);

  const link = display?.token ? `${window.location.origin}/till/display.html#${display.token}` : null;
  const code = useMemo(() => {
    if (!link) return null;
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    return qr.createDataURL(6, 12);
  }, [link]);

  if (!display) return null;
  const act = async (channel: TabletChannel, show: boolean) => {
    setBusy(true);
    try {
      setDisplay(await (invoke(channel) as Promise<LinkedDisplay>));
      setMessage(null);
      setShowCode(show);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  return (
    <section className="df-card p-6" data-testid="tablet-customer-display">
      <h3 className="text-lg font-bold">Customer display</h3>
      <p className="text-sm text-gray-600">A screen facing the customer. It shows the items, the total to pay and the change, never names or phone numbers.</p>

      {deviceInfo() && <BuiltInScreen onProblem={setMessage} />}
      {deviceInfo() && (
        <>
          <h4 className="pt-4 font-bold">Another tablet on the shop Wi-Fi</h4>
          <p className="text-sm text-gray-600">Works with no internet. Turn on <b>Screens on Wi-Fi</b> below and follow the steps there.</p>
        </>
      )}

      <h4 className="pt-4 font-bold">{deviceInfo() ? 'Another phone or tablet, through the internet' : 'Another phone or tablet'}</h4>
      <p className="text-sm text-gray-600">
        {display.token
          ? display.lastSeenAt
            ? `Connected. Last seen ${new Date(display.lastSeenAt).toLocaleTimeString('en-GB')}.`
            : 'Waiting for a screen. Scan the code with its camera.'
          : 'Any phone or tablet with internet, placed facing the customer.'}
      </p>
      {showCode && link && code && (
        <div className="flex flex-wrap items-center gap-4 pt-3">
          <img src={code} alt="Code to open the customer display" className="h-52 w-52 rounded-xl border bg-white" />
          <div className="min-w-0 flex-1 text-sm">
            <p>1. On the other phone or tablet, scan this code with the camera.</p>
            <p>2. Open the link, then tap the screen once to make it full screen.</p>
            <p>3. Turn off its automatic screen lock.</p>
            <p className="pt-2 break-all text-gray-500 select-all" data-testid="display-link">
              {link}
            </p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-3 pt-3">
        {display.token ? (
          <>
            <button type="button" className="df-btn df-btn-light h-11" onClick={() => setShowCode(!showCode)}>
              {showCode ? 'Hide the code' : 'Show the code'}
            </button>
            <button type="button" className="df-btn df-btn-light h-11" disabled={busy} onClick={() => void act(TabletChannel.DISPLAY_DISCONNECT, false)}>
              Disconnect
            </button>
          </>
        ) : (
          <button type="button" className="df-btn df-btn-primary h-11" disabled={busy} onClick={() => void act(TabletChannel.DISPLAY_CONNECT, true)}>
            Connect a screen
          </button>
        )}
      </div>
      {display.token && display.error && <Notice>Not reaching the customer display: {display.error}</Notice>}

      {!deviceInfo() && (
        <>
          <h4 className="pt-4 font-bold">A second monitor on this device</h4>
          <p className="text-sm text-gray-600">Opens a window to move to the other monitor. This works without the internet. Open it again after you restart the till.</p>
          <button type="button" className="df-btn df-btn-light mt-3 h-11" onClick={() => void window.dineflow.customerDisplay.preview()}>
            Open the customer window
          </button>
        </>
      )}
      {message && <Notice tone="red">{message}</Notice>}
    </section>
  );
}

/** Till tablets with a second screen facing the customer. */
function BuiltInScreen({ onProblem }: { onProblem: (message: string | null) => void }) {
  const [on, setOn] = useState(secondScreenOn);
  if (!deviceInfo()?.secondScreen) return null;
  const set = (to: boolean) =>
    void showSecondScreen(to).then(
      () => {
        setOn(to);
        onProblem(null);
      },
      (e: Error) => onProblem(e.message),
    );
  return (
    <label className="flex items-center gap-2 pt-4 font-bold">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      This tablet&apos;s own second screen
    </label>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { HubSettings as WifiHubSettings } from '../../../../pos/src/renderer/screens/HubSettings';
import type { HubStatus } from '../../../../pos/src/shared/ipc-contract';
import { Notice } from '../../../../pos/src/renderer/ui';
import { deviceInfo } from '../device';

/** The Android till app can be the hub on the shop Wi-Fi, like a Windows till. */
export function HubSettings() {
  return deviceInfo() ? <WifiHubSettings /> : <CloudKitchenScreens />;
}

/** Kitchen screens for a till in a browser: through DineFlow Cloud, as a browser cannot be the Wi-Fi hub. */
function CloudKitchenScreens() {
  const [cloud, setCloud] = useState<HubStatus['cloud'] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(() => void window.dineflow.hub.status().then((s) => setCloud(s.cloud)), []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 5_000);
    return () => clearInterval(timer);
  }, [load]);

  if (!cloud) return null;
  return (
    <section className="df-card p-6" data-testid="tablet-kitchen">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-lg font-bold">Kitchen screens</h3>
        <label className="ml-auto flex items-center gap-2 font-semibold">
          <input
            type="checkbox"
            aria-label="Send tickets to kitchen screens"
            checked={cloud.enabled}
            onChange={(e) =>
              void window.dineflow.hub.setCloud(e.target.checked).then((r) => {
                setMessage(r.ok ? null : r.message);
                load();
              })
            }
          />
          {cloud.enabled ? 'On' : 'Off'}
        </label>
      </div>
      <p className="text-sm text-gray-600">
        This till&apos;s tickets show on any kitchen screen added in the DineFlow dashboard (<b>Kitchen</b>, then <b>Screens</b>). This needs the internet. Without it, or without a second screen, use
        the <b>Kitchen</b> page of this till.
      </p>
      {message && <Notice tone="red">{message}</Notice>}
      {cloud.enabled && cloud.error && <Notice>Not reaching kitchen screens: {cloud.error}</Notice>}
      {cloud.enabled && !cloud.error && cloud.lastOkAt && <p className="text-sm text-gray-600">Last sent {new Date(cloud.lastOkAt).toLocaleTimeString('en-GB')}</p>}
    </section>
  );
}

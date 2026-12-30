import { HubDesk } from '../../../../pos/src/main/hub/hub-desk';
import { deviceAsk } from '../device-worker';

/**
 * The branch hub on a tablet. A browser cannot be a server, but the Android
 * till app can: it takes the requests from the shop Wi-Fi and hands each one
 * to HubDesk, the same code that answers on Windows.
 */
let addresses: string[] = [];
export const lanAddresses = (): string[] => {
  // The tablet can get another address while it runs, so ask again for next time.
  void deviceAsk()?.('lan-addresses', {}).then(
    (a) => (addresses = a as string[]),
    () => undefined,
  );
  return addresses;
};

export class HubServer extends HubDesk {
  running = false;
  port: number | null = null;

  async start(port: number): Promise<number> {
    const ask = deviceAsk();
    if (!ask) throw new Error('A website till cannot be the hub. Use the DineFlow till app.');
    addresses = (await ask('hub-start', { port })) as string[];
    HubServer.current = this;
    this.running = true;
    this.port = port;
    return port;
  }
  async stop(): Promise<void> {
    if (this.running) await deviceAsk()?.('hub-stop', {});
    this.running = false;
    this.port = null;
  }

  /** The hub that is on, for requests coming in from the app. */
  static current: HubServer | null = null;
}

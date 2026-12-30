import { deviceAsk, toBase64 } from '../device-worker';

/**
 * A web page cannot open a plain network connection, so in a browser a
 * network printer is out of reach. The Android till app opens it for the
 * page: this has just what the till's NetworkPrinter uses of node:net.
 */
export class Socket {
  private onError: (error: Error) => void = () => undefined;
  private to = { host: '', port: 0 };
  private open = true;

  setTimeout(): void {} // The app gives up after five seconds by itself.
  once(_event: 'error', handler: (error: Error) => void): void {
    this.onError = handler;
  }
  connect(port: number, host: string, ready: () => void): void {
    this.to = { host, port };
    ready();
  }
  end(bytes: Uint8Array, done: () => void): void {
    const ask = deviceAsk();
    const sent = ask ? ask('print-network', { ...this.to, data: toBase64(bytes) }) : Promise.reject(new Error('a browser cannot do this. Use the DineFlow till app, or choose "Print from this device"'));
    sent.then(
      () => this.open && done(),
      (e: unknown) => this.open && this.onError(e instanceof Error ? e : new Error(String(e))),
    );
  }
  destroy(): void {
    this.open = false;
  }
}

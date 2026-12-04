import { Socket } from 'node:net';
import { drawerKick, toEscPos } from './escpos.js';
import type { PrintDoc } from './receipt.js';

export type { PrinterConfig } from '../../shared/printer.js';
import type { PrinterConfig } from '../../shared/printer.js';

export interface Printer {
  print(doc: PrintDoc): Promise<void>;
  openDrawer(): Promise<void>;
}

const TIMEOUT_MS = 5_000;

export class NetworkPrinter implements Printer {
  constructor(private readonly config: Extract<PrinterConfig, { type: 'NETWORK' }>) {}

  print(doc: PrintDoc): Promise<void> {
    return this.send(toEscPos(doc, this.config.columns));
  }

  openDrawer(): Promise<void> {
    return this.send(drawerKick());
  }

  private send(bytes: Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new Socket();
      const fail = (message: string) => {
        socket.destroy();
        reject(new Error(message));
      };
      socket.setTimeout(TIMEOUT_MS, () => fail(`The printer at ${this.config.host} did not answer`));
      socket.once('error', (e) => fail(`Cannot reach the printer at ${this.config.host}: ${e.message}`));
      socket.connect(this.config.port, this.config.host, () => {
        socket.end(bytes, () => resolve());
      });
    });
  }
}

export class NoPrinter implements Printer {
  print(): Promise<void> {
    return Promise.reject(new Error('No printer is set up on this till'));
  }
  openDrawer(): Promise<void> {
    return Promise.resolve();
  }
}

export function validPrinterConfig(input: unknown): PrinterConfig {
  const c = input as Record<string, unknown> | null;
  if (!c || typeof c !== 'object') throw new Error('Choose a printer type');
  if (c.type === 'NONE') return { type: 'NONE' };
  if (c.type === 'NETWORK') {
    const host = String(c.host ?? '').trim();
    const port = Number(c.port ?? 9100);
    const columns = Number(c.columns ?? 48);
    // A printer on the restaurant's own network: an IP address or a plain host name.
    if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) throw new Error('Enter the printer IP address, e.g. 192.168.1.50');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be 1 to 65535 (usually 9100)');
    if (columns !== 32 && columns !== 48) throw new Error('Paper must be 58 mm (32) or 80 mm (48)');
    return { type: 'NETWORK', host, port, columns };
  }
  if (c.type === 'SYSTEM') {
    const deviceName = String(c.deviceName ?? '').trim();
    const widthMm = Number(c.widthMm ?? 80);
    if (!deviceName || deviceName.length > 200) throw new Error('Choose a Windows printer');
    if (widthMm !== 58 && widthMm !== 80) throw new Error('Paper must be 58 or 80 mm');
    return { type: 'SYSTEM', deviceName, widthMm };
  }
  throw new Error('Choose a printer type');
}

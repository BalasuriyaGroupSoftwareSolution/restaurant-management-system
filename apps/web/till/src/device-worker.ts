import type { AskDevice } from './messages';

/** The worker's way to the Android till app: through the page (device.ts). Null in a browser. */
let ask: AskDevice | null = null;

export const deviceAsk = (): AskDevice | null => ask;

export const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

/** Prints on a USB or Bluetooth printer of this tablet. */
export async function devicePrint(id: string, bytes: Uint8Array): Promise<void> {
  if (!ask) throw new Error('This printer works only in the DineFlow till app');
  await ask('print-device', { id, data: toBase64(bytes) });
}

/**
 * Browsers refuse plain http from a secure page, but another till's hub on
 * the shop Wi-Fi has nothing else. The app makes those calls itself.
 */
export function connectToDevice(device: AskDevice): void {
  ask = device;
  const browserFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith('http://') || url.startsWith(import.meta.env.VITE_BACKEND_API_URL as string)) return browserFetch(input, init);
    const headers = Object.fromEntries(new Headers(init?.headers));
    const r = (await device('lan-fetch', { url, method: init?.method ?? 'GET', headers, body: typeof init?.body === 'string' ? init.body : null })) as { status: number; body: string };
    return new Response(r.body, { status: r.status });
  };
}

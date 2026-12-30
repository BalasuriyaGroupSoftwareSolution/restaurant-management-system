import type { DeviceEvent, DeviceInfo } from './messages';

/**
 * The Android till app (apps/till-android). It shows this same website and
 * adds what a browser cannot do: printers, a small web server for screens on
 * the shop Wi-Fi, and a second built-in screen. In a normal browser it is not
 * there, and the till works as before.
 */
interface Bridge {
  postMessage(message: string): void;
  onmessage: ((event: { data: string }) => void) | null;
}
declare global {
  interface Window {
    dineflowDevice?: Bridge;
  }
}

const TIMEOUT_MS = 60_000;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let next = 1;
let info: DeviceInfo | null = null;
let onEvent: (event: DeviceEvent) => void = () => undefined;

/** What the app said about itself when the till started; null in a browser. */
export const deviceInfo = (): DeviceInfo | null => info;

export function callDevice<T = unknown>(call: string, args: Record<string, unknown> = {}): Promise<T> {
  const bridge = window.dineflowDevice;
  if (!bridge) return Promise.reject(new Error('This needs the DineFlow till app'));
  const id = next++;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    setTimeout(() => settle(id, { error: 'The till app did not answer' }), TIMEOUT_MS);
    bridge.postMessage(JSON.stringify({ id, call, args }));
  });
}

function settle(id: number, answer: { value?: unknown; error?: string }): void {
  const w = waiting.get(id);
  waiting.delete(id);
  if (answer.error !== undefined) w?.reject(new Error(answer.error));
  else w?.resolve(answer.value);
}

export async function connectDevice(on: (event: DeviceEvent) => void): Promise<DeviceInfo | null> {
  const bridge = window.dineflowDevice;
  if (!bridge) return null;
  onEvent = on;
  bridge.onmessage = ({ data }) => {
    const message = JSON.parse(data) as { id: number; value?: unknown; error?: string } | { event: DeviceEvent };
    if ('event' in message) onEvent(message.event);
    else settle(message.id, message);
  };
  info = await callDevice<DeviceInfo>('info');
  document.documentElement.dataset.device = 'android';
  return info;
}

const SECOND_SCREEN = 'dineflow-second-screen';
export const secondScreenOn = () => localStorage.getItem(SECOND_SCREEN) === '1';
/** Shows the customer display on the tablet's own second screen, now and at every start. */
export async function showSecondScreen(on: boolean): Promise<void> {
  await callDevice('second-screen', { on, path: '/till/display.html' });
  localStorage.setItem(SECOND_SCREEN, on ? '1' : '0');
}

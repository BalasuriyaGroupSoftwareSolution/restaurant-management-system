import { IpcChannel } from '../../../pos/src/shared/ipc-contract';
import { deviceInfo, showSecondScreen } from './device';
import type { DeviceInfo, FromWorker, ToWorker } from './messages';

/** The page's side of the till: sends each call to the worker that holds the till's data. */
type Ask = Extract<FromWorker, { type: 'ask' }>;
const waiting = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let worker: Worker | null = null;
let next = 1;

/** A second window (kitchen screen, customer screen) has no till of its own: it asks the till's window. */
const WINDOWS = 'dineflow-till-windows';
type Between = { to: 'till'; id: string; channel: string; args: unknown[] } | { to: 'window'; id: string; value?: unknown; error?: string };
/** All a second window may do. Nothing about money, staff or settings. */
const SECOND_WINDOW: ReadonlySet<string> = new Set([
  IpcChannel.GET_STATE,
  IpcChannel.KITCHEN_LIST,
  IpcChannel.KITCHEN_DONE,
  IpcChannel.KITCHEN_SET_STATUS,
  IpcChannel.KITCHEN_STATIONS,
]);
let tillWindow: BroadcastChannel | null = null;

export function joinTill(): void {
  tillWindow = new BroadcastChannel(WINDOWS);
  tillWindow.onmessage = ({ data }: MessageEvent<Between>) => {
    if (data.to === 'window') settle(data.id, data);
  };
}

function serveWindows(): void {
  const channel = new BroadcastChannel(WINDOWS);
  channel.onmessage = ({ data }: MessageEvent<Between>) => {
    if (data.to !== 'till') return;
    const answer = (a: { value?: unknown; error?: string }) => channel.postMessage({ to: 'window', id: data.id, ...a } satisfies Between);
    if (!SECOND_WINDOW.has(data.channel)) return answer({ error: 'Not allowed from this window' });
    invoke(data.channel, ...data.args).then(
      (value) => answer({ value }),
      (e: unknown) => answer({ error: e instanceof Error ? e.message : String(e) }),
    );
  };
}

function settle(id: string, result: { value?: unknown; error?: string }): void {
  const w = waiting.get(id);
  waiting.delete(id);
  if (result.error !== undefined) w?.reject(new Error(result.error));
  else w?.resolve(result.value);
}

const send = (message: ToWorker) => worker?.postMessage(message);

export function invoke(channel: string, ...args: unknown[]): Promise<never> {
  // Opened here, not in the worker: browsers only allow a new window straight from a tap.
  if (channel === IpcChannel.KITCHEN_OPEN_WINDOW) {
    window.open('/till/#kitchen', 'dineflow-kitchen', 'popup,width=1280,height=800');
    return Promise.resolve(undefined as never);
  }
  if (channel === IpcChannel.CUSTOMER_DISPLAY_PREVIEW) {
    if (deviceInfo()?.secondScreen) return showSecondScreen(true) as Promise<never>;
    window.open('/till/display.html', 'dineflow-customer', 'popup,width=1024,height=768');
    return Promise.resolve(undefined as never);
  }
  if (!worker && !tillWindow) return Promise.reject(new Error('The till has not started'));
  const id = worker ? String(next++) : crypto.randomUUID();
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    if (worker) return send({ type: 'call', id, channel, args });
    tillWindow!.postMessage({ to: 'till', id, channel, args } satisfies Between);
    setTimeout(() => settle(id, { error: 'Open the till in this browser first' }), 10_000);
  });
}

export function startTill(appVersion: string, device: DeviceInfo | null, on: { ask: (a: Ask) => Promise<unknown>; changed: () => void }): Promise<void> {
  return new Promise((resolve, reject) => {
    worker = new Worker(new URL('./till-worker.ts', import.meta.url), { type: 'module', name: 'dineflow-till' });
    worker.onerror = (e) => reject(new Error(e.message || 'The till could not start in this browser'));
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'started') {
        serveWindows();
        resolve();
      }
      else if (data.type === 'failed') reject(new Error(data.message));
      else if (data.type === 'changed') on.changed();
      else if (data.type === 'ask') {
        on.ask(data).then(
          (value) => send({ type: 'answer', id: data.id, value }),
          (e: unknown) => send({ type: 'answer', id: data.id, error: e instanceof Error ? e.message : String(e) }),
        );
      } else settle(data.id, data);
    };
    let last = 0;
    for (const name of ['pointerdown', 'keydown'] as const) {
      window.addEventListener(name, () => {
        if (Date.now() - last < 5_000) return;
        last = Date.now();
        send({ type: 'active' });
      });
    }
    send({ type: 'start', appVersion, device });
  });
}

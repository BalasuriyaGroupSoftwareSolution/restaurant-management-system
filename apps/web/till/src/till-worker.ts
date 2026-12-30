/// <reference lib="webworker" />
import './shims/buffer-global';
import sqlite3InitModule, { type SAHPoolUtil, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { MENU_PULL_INTERVAL_MS, OUTBOX_PUSH_INTERVAL_MS, type TerminalStaffSnapshot } from '@dineflow/shared-types';
import { CloudClient } from '../../../pos/src/main/cloud/cloud-client';
import { getMeta, setMeta } from '../../../pos/src/main/db/database';
import { HubError } from '../../../pos/src/main/hub/hub-devices';
import { registerIpc } from '../../../pos/src/main/ipc';
import { TerminalStore } from '../../../pos/src/main/pos/terminal-store';
import { PosService } from '../../../pos/src/main/pos/pos-service';
import { IpcChannel } from '../../../pos/src/shared/ipc-contract';
import { CustomerDisplays } from './customer-displays';
import { devicePrint, connectToDevice } from './device-worker';
import { drawPaper } from './draw-paper';
import { browserKeyStore } from './keys';
import { TabletChannel, THIS_DEVICE, type DeviceInfo, type FromWorker, type HubCall, type ToWorker } from './messages';
import { bringOverOldCashier } from './old-cashier';
import { sealPin } from './pin-vault';
import { MenuImageCache, setMenuImageCache } from './shims/menu-images';
import { HubServer } from './shims/hub-server';
import { websiteUpdate } from './shims/pos-updater';
import { opfsStore, setFileStore } from './shims/sqlite';

/** The till itself: the Windows till's PosService, running in the browser. Does what apps/pos/src/main/main.ts does on Windows. */
const CHECK_IN_EVERY_MS = 5 * 60_000;
const BACKUP_EVERY_MS = 6 * 60 * 60_000;
const PRINT_AGAIN_EVERY_MS = 10_000;
/** A tablet is easy to pick up, so it signs out when nobody uses it. Open orders stay on the till. */
const SIGN_OUT_AFTER_MS = 10 * 60_000;
/** Database, its journal, keys, and 14 backups with one spare each. */
const FILES = 40;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const say = (message: FromWorker) => scope.postMessage(message);
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
const asked = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let nextAsk = 1;
let lastActive = Date.now();
let noticeChange = () => undefined as void;

type AskBody = { what: 'print'; html: string } | { what: 'check-update' } | { what: 'start-update' } | { what: 'device'; call: string; args: Record<string, unknown> };
function ask(body: AskBody): Promise<unknown> {
  const id = nextAsk++;
  return new Promise((resolve, reject) => {
    asked.set(id, { resolve, reject });
    say({ type: 'ask', id, ...body });
  });
}

/** The cloud client, with PIN hashes sealed before the till saves them. */
class TabletCloud extends CloudClient {
  override async staff(...args: Parameters<CloudClient['staff']>): Promise<TerminalStaffSnapshot> {
    const snapshot = await super.staff(...args);
    const staff = await Promise.all(snapshot.staff.map(async (s) => ({ ...s, pinHash: s.pinHash && (await sealPin(s.pinHash)) })));
    return { ...snapshot, staff };
  }
}

/** After a reload the old page can hold the files for a moment longer, so try for a few seconds. */
async function openPool(sqlite3: Sqlite3Static): Promise<SAHPoolUtil> {
  // forceReinit… is missing from the package's types; without it a second try repeats the first answer.
  const options = { name: 'dineflow-till', initialCapacity: FILES, forceReinitIfPreviouslyFailed: true };
  for (let attempt = 1; ; attempt++) {
    try {
      return await sqlite3.installOpfsSAHPoolVfs(options);
    } catch (error) {
      if (attempt >= 15) throw new Error(`The till's saved data could not be opened. Close other DineFlow tabs and try again. (${error instanceof Error ? error.message : String(error)})`, { cause: error });
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

async function start(appVersion: string, device: DeviceInfo | null): Promise<void> {
  if (device) connectToDevice((call, args) => ask({ what: 'device', call, args }));
  const sqlite3 = await sqlite3InitModule();
  if (!('storage' in navigator) || !navigator.storage.getDirectory) {
    throw new Error('This browser is too old to keep sales safely. Update it, or use Chrome or Safari.');
  }
  const pool = await openPool(sqlite3);
  if (pool.getCapacity() < FILES) await pool.addCapacity(FILES - pool.getCapacity());
  setFileStore(opfsStore(sqlite3, pool));

  const keys = browserKeyStore();
  setMenuImageCache(new MenuImageCache());
  websiteUpdate.check = () => ask({ what: 'check-update' }) as Promise<string | null>;
  websiteUpdate.start = () => void ask({ what: 'start-update' });

  const pos = new PosService({
    dbFile: 'pos.db',
    backupDir: 'backups',
    keys,
    cloud: new TabletCloud((...args) => fetch(...args)),
    appVersion,
    idleSeconds: () => (Date.now() - lastActive) / 1000,
    systemPrint: async (html) => void (await ask({ what: 'print', html })),
    devicePrint,
    drawPaper,
  });
  await bringOverOldCashier(pos.database, keys);
  const turnOnCloudKitchen = () => {
    // A browser cannot be the Wi-Fi hub, so kitchen screens get a tablet's tickets through the cloud unless a manager turns it off.
    if (pos.state().paired && getMeta(pos.database, 'kds_cloud') === null) setMeta(pos.database, 'kds_cloud', '1');
  };
  turnOnCloudKitchen();
  void pos.startHub();

  const terminals = new TerminalStore(pos.database, keys);
  const displays = new CustomerDisplays(pos, () => terminals.credentials());
  const ipcMain = { handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => void handlers.set(channel, handler) };
  registerIpc(
    ipcMain as unknown as Parameters<typeof registerIpc>[0],
    () => pos,
    () => scope.location.origin,
    () => Promise.resolve([THIS_DEVICE]),
    undefined, // the page opens the kitchen window
    displays,
  );
  for (const [channel, handler] of Object.entries(displays.handlers())) handlers.set(channel, handler);
  handlers.set(TabletChannel.HUB_REQUEST, (_event, call) => {
    const { body, ...request } = call as HubCall;
    // The app already refuses more than the hub ever takes.
    const text = (max: number) => (body.length > max ? Promise.reject(new HubError(413, 'Too much data')) : Promise.resolve(body));
    if (!HubServer.current?.running) throw new Error('The hub is off');
    return HubServer.current.answer({ ...request, text });
  });
  const pair = handlers.get(IpcChannel.PAIR)!;
  handlers.set(IpcChannel.PAIR, async (...args) => {
    const result = await pair(...args);
    turnOnCloudKitchen();
    void pos.startHub();
    return result;
  });

  // The page asks for the till's state again when what it shows in the header is out of date.
  const header = () => {
    const { online, outbox } = pos.state();
    return `${online} ${outbox.pending}`;
  };
  let shown = header();
  noticeChange = () => {
    const now = header();
    if (now === shown) return;
    shown = now;
    say({ type: 'changed' });
  };
  const tellIfChanged = (work: () => Promise<unknown>) => async () => {
    await work();
    noticeChange();
  };
  void tellIfChanged(() => pos.checkIn())();
  scope.addEventListener('online', () => void tellIfChanged(() => pos.checkIn())());
  setInterval(() => void tellIfChanged(() => pos.checkIn())(), CHECK_IN_EVERY_MS);
  setInterval(() => void tellIfChanged(() => pos.pullMenu())(), MENU_PULL_INTERVAL_MS);
  setInterval(() => void tellIfChanged(() => pos.pushOutbox())(), OUTBOX_PUSH_INTERVAL_MS);
  // Only with real printers: in a browser every try would open the print window.
  if (device) setInterval(() => void tellIfChanged(() => pos.printAgain())(), PRINT_AGAIN_EVERY_MS);
  setInterval(() => pos.backupNow(), BACKUP_EVERY_MS);
  setInterval(() => void pos.autoUpdateTick(), 60_000);
  setInterval(() => {
    if (!pos.pin.current() || Date.now() - lastActive < SIGN_OUT_AFTER_MS) return;
    pos.pin.signOut();
    say({ type: 'changed' });
  }, 10_000);
}

const trusted = { senderFrame: { url: scope.location.origin, parent: null } };

scope.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  switch (data.type) {
    case 'start':
      start(data.appVersion, data.device).then(
        () => say({ type: 'started' }),
        (e: unknown) => say({ type: 'failed', message: e instanceof Error ? e.message : String(e) }),
      );
      return;
    case 'active':
      lastActive = Date.now();
      return;
    case 'answer': {
      const w = asked.get(data.id);
      asked.delete(data.id);
      if (data.error !== undefined) w?.reject(new Error(data.error));
      else w?.resolve(data.value);
      return;
    }
    case 'call':
      lastActive = data.channel === IpcChannel.SIGN_IN ? Date.now() : lastActive;
      Promise.resolve()
        .then(() => {
          const handler = handlers.get(data.channel);
          if (!handler) throw new Error('This is not available on a website till');
          return handler(trusted, ...data.args);
        })
        .then(
          (value) => {
            say({ type: 'result', id: data.id, value });
            if (data.channel !== IpcChannel.GET_STATE) noticeChange();
          },
          (e: unknown) => say({ type: 'result', id: data.id, error: e instanceof Error ? e.message : String(e) }),
        );
  }
};

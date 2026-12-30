import { app, BrowserWindow, dialog, ipcMain, Notification, powerMonitor, protocol, safeStorage, session, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MENU_PULL_INTERVAL_MS, OUTBOX_PUSH_INTERVAL_MS } from '@dineflow/shared-types';
import { KeyStore } from './secrets.js';
import { PosService } from './pos/pos-service.js';
import { registerIpc } from './ipc.js';
import type { DrawPaper } from './printing/escpos.js';
import { toDotsHtml } from './printing/receipt-html.js';
import { CustomerDisplay } from './customer-display.js';
import { checkInstallerPublisher } from './cloud/installer-signature.js';
import { UpdateNotifier } from './cloud/update-notifier.js';
import { MENU_IMAGE_SCHEME, MenuImageCache, useMenuImageCache } from './cloud/menu-images.js';
import {
  contentSecurityPolicy,
  FORBIDDEN_SWITCHES,
  isAllowedNavigation,
  permissionAllowed,
  secureWebPreferences,
} from './security.js';

const CHECK_IN_EVERY_MS = 5 * 60_000;
const BACKUP_EVERY_MS = 6 * 60 * 60_000;
const PRINT_AGAIN_EVERY_MS = 10_000;
/** How often the till asks itself whether it may install a downloaded update now. */
const AUTO_UPDATE_TICK_MS = 60_000;

const devServerUrl = app.isPackaged ? null : (process.env.DINEFLOW_DEV_SERVER_URL ?? null);
const appUrl = devServerUrl ?? pathToFileURL(join(__dirname, '../renderer/index.html')).toString();

// Refuse debugging switches in the shipped app (fuses also turn off ELECTRON_RUN_AS_NODE and --inspect).
if (app.isPackaged && FORBIDDEN_SWITCHES.some((s) => app.commandLine.hasSwitch(s))) {
  app.exit(1);
}

// Development and tests only: keep data in another folder.
if (!app.isPackaged && process.env.DINEFLOW_USER_DATA) {
  app.setPath('userData', process.env.DINEFLOW_USER_DATA);
}

// One POS per Windows user: two copies would fight over the database.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

// Every renderer is sandboxed. (Linux CI runs as root, where Chromium needs --no-sandbox; never on Windows.)
if (!(process.platform === 'linux' && app.commandLine.hasSwitch('no-sandbox'))) {
  app.enableSandbox();
}

// Linux development machines often have no keyring; Windows always uses DPAPI.
if (!app.isPackaged && process.platform === 'linux') {
  app.commandLine.appendSwitch('password-store', 'basic');
}

// Menu photos kept on this PC are shown as dfimg://menu/<file>. Must be declared before the app is ready.
protocol.registerSchemesAsPrivileged([{ scheme: MENU_IMAGE_SCHEME, privileges: { standard: true, secure: true } }]);

let pos: PosService | null = null;
let win: BrowserWindow | null = null;
const updateNotifier = new UpdateNotifier();
// Windows shows notifications only for an app with this id (the same appId the installer registers).
if (process.platform === 'win32') app.setAppUserModelId('lk.balasuriyagroup.dineflow.pos');

/** Windows pop-up when an update is downloaded; clicking it brings the till to the front. */
function notifyUpdate(): void {
  if (!pos || !Notification.isSupported()) return;
  const toast = updateNotifier.next(pos.state().update);
  if (!toast) return;
  const notification = new Notification({ title: toast.title, body: toast.body });
  notification.on('click', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  notification.show();
}

function startPos(): PosService {
  const data = app.getPath('userData');
  // Linux development machines without a keyring only (never Windows, never packaged).
  if (!app.isPackaged && process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    safeStorage.setUsePlainTextEncryption(true);
  }
  // DPAPI on Windows: only this Windows user on this PC can unlock the keys.
  const keys = new KeyStore(join(data, 'keys'), {
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    encrypt: (plain) => safeStorage.encryptString(plain),
    decrypt: (cipher) => safeStorage.decryptString(cipher),
  });
  return new PosService({
    dbFile: join(data, 'pos.db'),
    backupDir: join(data, 'backups'),
    keys,
    appVersion: app.getVersion(),
    quitApp: () => app.quit(),
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    // Windows only: the update must be signed by the same publisher as this POS (skipped while the POS itself is unsigned).
    verifyInstaller:
      process.platform === 'win32'
        ? (installer) => checkInstallerPublisher(installer, process.execPath, undefined, (m) => console.warn(`[updates] ${m}`))
        : undefined,
    systemPrint,
    drawPaper,
  });
}

/** Prints a receipt page on a Windows printer from a hidden window with no scripts. */
async function systemPrint(html: string, deviceName: string): Promise<void> {
  const printWindow = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
  });
  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise<void>((resolve, reject) =>
      printWindow.webContents.print({ silent: true, deviceName, printBackground: false }, (ok, reason) =>
        ok ? resolve() : reject(new Error(`Printing failed: ${reason}`)),
      ),
    );
  } finally {
    printWindow.destroy();
  }
}

/**
 * Draws a receipt for a thermal printer, one pixel per dot, when it has
 * letters the printer does not know (Sinhala, Tamil). Same hidden window
 * with no scripts; the empty paper below the text is cut off.
 */
const drawPaper: DrawPaper = async (doc, widthDots) => {
  const height = 200 + doc.parts.length * 140;
  const paper = new BrowserWindow({
    show: false,
    frame: false,
    useContentSize: true,
    width: widthDots,
    height,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, offscreen: true },
  });
  try {
    paper.setContentSize(widthDots, height);
    await paper.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(toDotsHtml(doc, widthDots))}`);
    const image = (await paper.webContents.capturePage()).resize({ width: widthDots });
    const size = image.getSize();
    const pixels = image.toBitmap(); // blue, green, red, alpha
    const dark = new Uint8Array(size.width * size.height);
    let bottom = 0;
    for (let i = 0; i < dark.length; i++) {
      if (pixels[i * 4]! + pixels[i * 4 + 1]! + pixels[i * 4 + 2]! >= 450) continue;
      dark[i] = 1;
      bottom = Math.floor(i / size.width) + 1;
    }
    if (bottom === 0) throw new Error('The page could not be drawn');
    return { width: size.width, height: bottom, dark: dark.subarray(0, bottom * size.width) };
  } finally {
    paper.destroy();
  }
};

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    title: 'DineFlow POS',
    webPreferences: { ...secureWebPreferences(join(__dirname, 'preload.cjs')), devTools: !app.isPackaged },
  });
  window.once('ready-to-show', () => window.show());
  void window.loadURL(appUrl);
  return window;
}

let kitchenWin: BrowserWindow | null = null;

/** The kitchen screen in its own window, e.g. on a second monitor facing the kitchen. */
function openKitchenWindow(): void {
  if (kitchenWin && !kitchenWin.isDestroyed()) {
    kitchenWin.focus();
    return;
  }
  kitchenWin = new BrowserWindow({
    width: 1280,
    height: 800,
    autoHideMenuBar: true,
    title: 'DineFlow Kitchen',
    webPreferences: { ...secureWebPreferences(join(__dirname, 'preload.cjs')), devTools: !app.isPackaged },
  });
  void kitchenWin.loadURL(`${appUrl}#kitchen`);
  kitchenWin.on('closed', () => (kitchenWin = null));
}

app.on('web-contents-created', (_event, contents) => {
  // No new windows; links to the web open in the normal browser.
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, appUrl)) event.preventDefault();
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAllowedNavigation(url, appUrl)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

void app.whenReady().then(() => {
  const devOrigin = devServerUrl ? new URL(devServerUrl).origin : null;
  const csp = contentSecurityPolicy(devOrigin);
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => callback(permissionAllowed(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permissionAllowed(permission));
  session.defaultSession.setDevicePermissionHandler(() => false);

  const images = new MenuImageCache(join(app.getPath('userData'), 'menu-images'));
  useMenuImageCache(images);
  // Only files from the photo folder, only by a valid photo name; anything else is "not found".
  protocol.handle(MENU_IMAGE_SCHEME, (request) => {
    const url = new URL(request.url);
    const found = url.hostname === 'menu' ? images.read(decodeURIComponent(url.pathname.slice(1))) : null;
    if (!found) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(found.body), {
      headers: { 'Content-Type': found.contentType, 'Cache-Control': 'max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
    });
  });

  try {
    pos = startPos();
    // The branch hub (kitchen screens on Wi-Fi) starts again if a manager turned it on.
    void pos.startHub();
  } catch (error) {
    dialog.showErrorBox('DineFlow POS cannot start', error instanceof Error ? error.message : String(error));
    app.exit(1);
    return;
  }
  const customerDisplay = new CustomerDisplay({
    url: appUrl,
    preload: join(__dirname, 'customer-preload.cjs'),
    devTools: !app.isPackaged,
    tillWindow: () => win,
    config: () => pos!.customerDisplayConfig(),
    idleView: () => pos!.customerView(null, 'ORDER'),
  });
  registerIpc(
    ipcMain,
    () => pos!,
    () => appUrl,
    async () => (win ? (await win.webContents.getPrintersAsync()).map((p) => p.name) : []),
    openKitchenWindow,
    customerDisplay,
  );
  win = createWindow();
  customerDisplay.start();

  void pos.checkIn();
  setInterval(() => void pos?.checkIn(), CHECK_IN_EVERY_MS);
  setInterval(() => void pos?.pullMenu(), MENU_PULL_INTERVAL_MS);
  setInterval(() => void pos?.pushOutbox(), OUTBOX_PUSH_INTERVAL_MS);
  setInterval(() => void pos?.printAgain(), PRINT_AGAIN_EVERY_MS);
  setInterval(() => pos?.backupNow(), BACKUP_EVERY_MS);
  // Development builds never replace themselves.
  if (app.isPackaged) setInterval(() => void pos?.autoUpdateTick(), AUTO_UPDATE_TICK_MS);
  setInterval(notifyUpdate, AUTO_UPDATE_TICK_MS);
});

app.on('window-all-closed', () => {
  if (pos) {
    pos.backupNow();
    pos.close();
    pos = null;
  }
  app.quit();
});

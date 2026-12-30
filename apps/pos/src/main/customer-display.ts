import { BrowserWindow, screen } from 'electron';
import { CUSTOMER_VIEW_CHANGED, type CustomerDisplayConfig, type CustomerDisplayStatus, type CustomerView } from '../shared/customer-display.js';
import { pickCustomerScreen } from './pos/customer-view.js';
import { secureWebPreferences } from './security.js';

export interface CustomerDisplayOptions {
  /** The app's page; the customer screen is the same page with #customer. */
  url: string;
  /** The read-only preload: this window cannot call the till. */
  preload: string;
  devTools: boolean;
  tillWindow: () => BrowserWindow | null;
  config: () => CustomerDisplayConfig;
  idleView: () => CustomerView;
}

/**
 * The window facing the customer. It fills the second monitor, never takes
 * the keyboard from the till (a barcode scanner keeps working), and follows
 * monitors being plugged in and out.
 */
export class CustomerDisplay {
  private full: BrowserWindow | null = null;
  private preview: BrowserWindow | null = null;
  private showingOn: number | null = null;
  private view: CustomerView | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: CustomerDisplayOptions) {}

  start(): void {
    const again = () => this.placeSoon();
    screen.on('display-added', again);
    screen.on('display-removed', again);
    screen.on('display-metrics-changed', again);
    const till = this.options.tillWindow();
    till?.on('move', again);
    // Without this, a closed till would leave a window behind that nobody can close.
    till?.on('closed', () => this.closeAll());
    this.place();
  }

  current(): CustomerView {
    return this.view ?? this.options.idleView();
  }

  show(view: CustomerView): void {
    this.view = view;
    for (const w of [this.full, this.preview]) {
      if (w && !w.isDestroyed()) w.webContents.send(CUSTOMER_VIEW_CHANGED, view);
    }
  }

  status(): CustomerDisplayStatus {
    const tillScreen = this.tillScreenId();
    return {
      config: this.options.config(),
      screens: screen.getAllDisplays().map((d, i) => ({
        id: d.id,
        label: d.label || `Monitor ${i + 1}`,
        width: Math.round(d.size.width * d.scaleFactor),
        height: Math.round(d.size.height * d.scaleFactor),
        till: d.id === tillScreen,
      })),
      showingOn: this.full ? this.showingOn : null,
    };
  }

  /** Opens, moves or closes the full-screen window to match the settings and the monitors. */
  place(): void {
    const till = this.options.tillWindow();
    if (!till || till.isDestroyed()) return;
    const displays = screen.getAllDisplays();
    const id = pickCustomerScreen(displays.map((d) => d.id), this.tillScreenId(), this.options.config());
    const target = displays.find((d) => d.id === id);
    if (!target) {
      this.full?.destroy();
      this.full = null;
      this.showingOn = null;
      return;
    }
    if (!this.full) {
      const w = this.makeWindow({ ...target.bounds, frame: false, focusable: false, skipTaskbar: true, resizable: false, show: false });
      // Above the Windows taskbar on that monitor.
      w.setAlwaysOnTop(true, 'screen-saver');
      w.once('ready-to-show', () => !w.isDestroyed() && w.showInactive());
      w.on('closed', () => {
        if (this.full === w) this.full = null;
      });
      this.full = w;
    }
    // Set again after creating it: monitors with different scaling get the wrong size the first time.
    this.full.setBounds(target.bounds);
    this.showingOn = target.id;
  }

  /** An ordinary window with the same content, to try it on a PC with one monitor. */
  openPreview(): void {
    if (this.preview && !this.preview.isDestroyed()) return this.preview.focus();
    const w = this.makeWindow({ width: 1024, height: 600, title: 'DineFlow customer display (preview)' });
    w.on('closed', () => (this.preview = null));
    this.preview = w;
  }

  closeAll(): void {
    if (this.timer) clearTimeout(this.timer);
    this.full?.destroy();
    this.preview?.destroy();
    this.full = this.preview = null;
  }

  private placeSoon(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.place(), 400);
  }

  private tillScreenId(): number {
    const till = this.options.tillWindow();
    return till && !till.isDestroyed() ? screen.getDisplayMatching(till.getBounds()).id : screen.getPrimaryDisplay().id;
  }

  private makeWindow(extra: Electron.BrowserWindowConstructorOptions): BrowserWindow {
    const w = new BrowserWindow({
      autoHideMenuBar: true,
      backgroundColor: '#1c1f24',
      ...extra,
      webPreferences: { ...secureWebPreferences(this.options.preload), devTools: this.options.devTools },
    });
    void w.loadURL(`${this.options.url}#customer`);
    return w;
  }
}

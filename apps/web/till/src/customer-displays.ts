import type { CustomerView } from '../../../pos/src/shared/customer-display';
import type { CustomerDisplayPort } from '../../../pos/src/main/ipc';
import { getMeta, setMeta } from '../../../pos/src/main/db/database';
import type { DeviceCredentials } from '../../../pos/src/main/cloud/cloud-client';
import type { PosService } from '../../../pos/src/main/pos/pos-service';
import { DISPLAY_CHANNEL, TabletChannel, type BetweenDisplay, type LinkedDisplay } from './messages';

/** Less than the cloud's three minutes, after which a quiet till's bill is taken off the screen. */
const AT_LEAST_EVERY_MS = 60_000;
const RETRY_MS = 5_000;
const TOKEN = 'tablet_display_token';

/**
 * The screen facing the customer. A browser cannot use a second monitor by
 * itself, so there are two ways: a second window of this browser, and any
 * phone or tablet that opens this till's link (through DineFlow Cloud).
 */
export class CustomerDisplays implements CustomerDisplayPort {
  private view: CustomerView;
  private readonly windows = new BroadcastChannel(DISPLAY_CHANNEL);
  private sending = false;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastSeenAt: string | null = null;
  private error: string | null = null;

  constructor(
    private readonly pos: PosService,
    private readonly credentials: () => DeviceCredentials | null,
  ) {
    this.view = pos.customerView(null, 'ORDER');
    this.windows.onmessage = ({ data }: MessageEvent<BetweenDisplay>) => {
      if (data.type === 'hello') this.windows.postMessage({ type: 'view', view: this.view } satisfies BetweenDisplay);
    };
    void this.send();
  }

  show(view: CustomerView): void {
    this.view = view;
    this.windows.postMessage({ type: 'view', view } satisfies BetweenDisplay);
    void this.send();
  }

  current(): CustomerView {
    return this.view;
  }

  // Monitors: a browser does not know them. The tablet's own settings card is used instead.
  status(): ReturnType<CustomerDisplayPort['status']> {
    return { config: this.pos.customerDisplayConfig(), screens: [], showingOn: null };
  }
  place(): void {}
  openPreview(): void {}

  linked(): LinkedDisplay {
    return { token: getMeta(this.pos.database, TOKEN) || null, lastSeenAt: this.lastSeenAt, error: this.error };
  }

  async connect(): Promise<LinkedDisplay> {
    this.managersOnly();
    const { token } = (await this.call('POST')) as { token: string };
    setMeta(this.pos.database, TOKEN, token);
    this.lastSeenAt = null;
    await this.send();
    return this.linked();
  }

  async disconnect(): Promise<LinkedDisplay> {
    this.managersOnly();
    await this.call('DELETE');
    setMeta(this.pos.database, TOKEN, '');
    return this.linked();
  }

  handlers(): Partial<Record<TabletChannel, () => unknown>> {
    return {
      [TabletChannel.DISPLAY_GET]: () => this.linked(),
      [TabletChannel.DISPLAY_CONNECT]: () => this.connect(),
      [TabletChannel.DISPLAY_DISCONNECT]: () => this.disconnect(),
    };
  }

  private managersOnly(): void {
    if (!this.pos.pin.can('settings.manage')) throw new Error('Only a manager with settings permission can change the customer display');
  }

  /** Sends the newest view, one at a time: a slow connection skips the ones in between. */
  private async send(): Promise<void> {
    if (this.sending) {
      this.again = true;
      return;
    }
    clearTimeout(this.timer);
    if (!getMeta(this.pos.database, TOKEN)) return;
    this.sending = true;
    try {
      const answer = (await this.call('PUT', { view: this.view })) as { connected: boolean; lastSeenAt: string | null };
      this.lastSeenAt = answer.lastSeenAt;
      this.error = null;
      if (!answer.connected) setMeta(this.pos.database, TOKEN, '');
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
    this.sending = false;
    if (this.again) {
      this.again = false;
      return void this.send();
    }
    this.timer = setTimeout(() => void this.send(), this.error ? RETRY_MS : AT_LEAST_EVERY_MS);
  }

  private async call(method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<unknown> {
    const creds = this.credentials();
    if (!creds) throw new Error('Pair this till first');
    const response = await fetch(`${creds.apiUrl}/terminals/me/customer-display`, {
      method,
      headers: { Authorization: `Device ${creds.terminalId}.${creds.deviceSecret}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {
      throw new Error('This needs the internet');
    });
    if (!response.ok) throw new Error(`DineFlow Cloud answered ${response.status}`);
    return response.status === 204 ? null : response.json();
  }
}

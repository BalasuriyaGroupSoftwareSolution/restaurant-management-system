import type { PosUpdateState } from '../../shared/ipc-contract.js';

export interface UpdateToast {
  title: string;
  body: string;
}

/**
 * Decides when to show a Windows notification (bottom-right pop-up) about a
 * POS update: once per downloaded version while the app runs, like Windows
 * Update. Clicking it brings the till to the front, where the banner has
 * Install now and Postpone.
 */
export class UpdateNotifier {
  private notifiedVersion: string | null = null;

  /** Returns the notification to show now, or null. */
  next(update: PosUpdateState): UpdateToast | null {
    if (update.status !== 'READY' || !update.availableVersion) return null;
    if (update.availableVersion === this.notifiedVersion) return null;
    this.notifiedVersion = update.availableVersion;
    const required = update.mandatory ? ' (required)' : '';
    return {
      title: `DineFlow POS v${update.availableVersion} is ready${required}`,
      body: update.mandatory
        ? 'It installs by itself when the till is free. Click to open the till and install now.'
        : 'It installs by itself when the till is free. Click to open the till and install now or postpone.',
    };
  }
}

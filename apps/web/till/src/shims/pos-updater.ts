import type { ActionResult, PosUpdateState } from '../../../../pos/src/shared/ipc-contract';

/** Website tills are numbered by build time, e.g. 0.1.0-web.2612301845. */
const build = (v: string) => Number(v.split('-web.')[1] ?? 0);
export const isNewerVersion = (remote: string, current: string): boolean => build(remote) > build(current);

/** Set by the worker: asks the page to look for a newer website, and to start it. */
export const websiteUpdate: { check: () => Promise<string | null>; start: () => void } = {
  check: () => Promise.resolve(null),
  start: () => undefined,
};

/**
 * Updates on a tablet: the newer website is downloaded in the background and
 * starts by the same rules as the Windows installer (never with an open order
 * or in the middle of a shift), after a backup.
 */
export class PosUpdater {
  private current: PosUpdateState = {
    status: 'IDLE',
    availableVersion: null,
    releaseNotes: null,
    mandatory: false,
    downloadedFile: null,
    checkedAt: null,
    error: null,
    waitingFor: null,
    postponedUntil: null,
    canPostponeUntil: null,
    failedAttempts: 0,
  };

  constructor(private readonly options: { now?: () => number }) {}

  state(): PosUpdateState {
    return { ...this.current };
  }

  async checkAndDownload(): Promise<ActionResult> {
    try {
      const version = await websiteUpdate.check();
      this.current = {
        ...this.current,
        status: version ? 'READY' : 'UP_TO_DATE',
        availableVersion: version,
        checkedAt: new Date((this.options.now ?? Date.now)()).toISOString(),
        error: null,
      };
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.current = { ...this.current, error: message };
      return { ok: false, message };
    }
  }

  setSchedule(schedule: Pick<PosUpdateState, 'waitingFor' | 'postponedUntil' | 'canPostponeUntil' | 'failedAttempts'>): void {
    this.current = { ...this.current, ...schedule };
  }

  installReady(beforeQuitBackup: () => void): Promise<ActionResult> {
    if (this.current.status !== 'READY') return Promise.resolve({ ok: false, message: 'No update is ready' });
    beforeQuitBackup();
    websiteUpdate.start();
    return Promise.resolve({ ok: true });
  }
}

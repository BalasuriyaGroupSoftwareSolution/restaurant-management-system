import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { PosUpdateManifest } from '@dineflow/shared-types';
import type { ActionResult, PosUpdateState } from '../../shared/ipc-contract.js';
import { CloudClient } from './cloud-client.js';

/** Compares two semver strings (e.g. "0.10.0" > "0.2.0"). Returns true if remote > current. */
export function isNewerVersion(remote: string, current: string): boolean {
  const [rCore, rPre] = remote.trim().split('-', 2);
  const [cCore, cPre] = current.trim().split('-', 2);
  const rParts = rCore!.split('.').map(Number);
  const cParts = cCore!.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (rParts[i] ?? 0) - (cParts[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  if (!rPre && cPre) return true;
  if (rPre && !cPre) return false;
  return (rPre ?? '').localeCompare(cPre ?? '') > 0;
}

export async function verifyInstallerChecksums(
  filePath: string,
  expectedSha512: string,
  expectedSha256: string | null,
): Promise<boolean> {
  if (!existsSync(filePath)) return false;
  const h512 = createHash('sha512');
  const h256 = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    const buf = chunk as Buffer;
    h512.update(buf);
    if (expectedSha256) h256.update(buf);
  }
  const actual512 = h512.digest('base64');
  if (actual512 !== expectedSha512.trim()) return false;
  if (expectedSha256 && h256.digest('hex').toLowerCase() !== expectedSha256.trim().toLowerCase()) {
    return false;
  }
  return true;
}

export interface PosUpdaterOptions {
  updateDir: string;
  currentVersion: string;
  cloud: CloudClient;
  fetchImpl?: typeof fetch;
  now?: () => number;
  launchInstaller?: (installerPath: string) => void;
  quitApp?: () => void;
  /** Extra check before an installer may run (the Windows publisher check). Returns null if OK, else the reason. */
  verifyInstaller?: (installerPath: string) => Promise<string | null>;
}

/**
 * NSIS switches for a silent upgrade: /S = no windows, --updated = this is an
 * update (skip the uninstall pages, keep data), --force-run = start DineFlow POS
 * again when the install is done.
 */
export const SILENT_UPDATE_ARGS = ['/S', '--updated', '--force-run'] as const;

/**
 * Checks DineFlow Cloud for a newer POS Windows installer, downloads it in the
 * background and verifies its SHA-512 / SHA-256 checksum and publisher. Running
 * it is decided elsewhere (PosService + update-policy: never mid-order).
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
  private latestManifest: PosUpdateManifest | null = null;
  private inflight: Promise<ActionResult> | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly options: PosUpdaterOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  state(): PosUpdateState {
    return { ...this.current };
  }

  async checkAndDownload(apiUrl: string, terminalId?: string | null): Promise<ActionResult> {
    if (this.inflight) return this.inflight;
    this.inflight = this.doCheckAndDownload(apiUrl, terminalId ?? null).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async doCheckAndDownload(apiUrl: string, terminalId: string | null): Promise<ActionResult> {
    // Keep a downloaded update showing as READY while checking again.
    if (this.current.status !== 'READY') this.current = { ...this.current, status: 'CHECKING', error: null };
    try {
      const manifest = await this.options.cloud.latestUpdate(apiUrl, terminalId);
      const checkedAt = new Date(this.now()).toISOString();
      if (!manifest || !isNewerVersion(manifest.version, this.options.currentVersion)) {
        this.latestManifest = null;
        this.current = {
          ...this.current,
          status: 'UP_TO_DATE',
          availableVersion: null,
          releaseNotes: null,
          mandatory: false,
          downloadedFile: null,
          checkedAt,
          error: null,
        };
        return { ok: true };
      }

      this.latestManifest = manifest;
      const safeName = basename(manifest.fileName);
      if (!safeName.toLowerCase().endsWith('.exe')) {
        throw new Error('Invalid update package filename');
      }
      mkdirSync(this.options.updateDir, { recursive: true });
      const targetPath = join(this.options.updateDir, safeName);

      if (await verifyInstallerChecksums(targetPath, manifest.sha512, manifest.sha256)) {
        await this.checkPublisher(targetPath);
        this.current = {
          ...this.current,
          status: 'READY',
          availableVersion: manifest.version,
          releaseNotes: manifest.releaseNotes,
          mandatory: manifest.mandatory,
          downloadedFile: targetPath,
          checkedAt,
          error: null,
        };
        return { ok: true };
      }

      this.current = {
        ...this.current,
        status: 'DOWNLOADING',
        availableVersion: manifest.version,
        releaseNotes: manifest.releaseNotes,
        mandatory: manifest.mandatory,
        downloadedFile: null,
        checkedAt,
        error: null,
      };

      const downloadUrl = CloudClient.normaliseApiUrl(manifest.downloadUrl);
      const partPath = `${targetPath}.part`;
      rmSync(partPath, { force: true });

      const response = await this.fetchImpl(downloadUrl, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok || !response.body) {
        throw new Error(`Could not download update (${response.status})`);
      }

      await pipeline(Readable.fromWeb(response.body as never), createWriteStream(partPath));
      const valid = await verifyInstallerChecksums(partPath, manifest.sha512, manifest.sha256);
      if (!valid) {
        rmSync(partPath, { force: true });
        throw new Error('Downloaded update failed checksum verification');
      }
      try {
        await this.checkPublisher(partPath);
      } catch (error) {
        rmSync(partPath, { force: true });
        throw error;
      }
      rmSync(targetPath, { force: true });
      renameSync(partPath, targetPath);

      this.current = {
        ...this.current,
        status: 'READY',
        availableVersion: manifest.version,
        releaseNotes: manifest.releaseNotes,
        mandatory: manifest.mandatory,
        downloadedFile: targetPath,
        checkedAt,
        error: null,
      };
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.current = {
        ...this.current,
        status: 'ERROR',
        checkedAt: new Date(this.now()).toISOString(),
        error: message,
      };
      return { ok: false, message };
    }
  }

  private async checkPublisher(filePath: string): Promise<void> {
    const problem = this.options.verifyInstaller ? await this.options.verifyInstaller(filePath) : null;
    if (problem) {
      rmSync(filePath, { force: true });
      throw new Error(problem);
    }
  }

  /** Lets PosService add the auto-install details (waiting for, postponed until) to the state. */
  setSchedule(schedule: Pick<PosUpdateState, 'waitingFor' | 'postponedUntil' | 'canPostponeUntil' | 'failedAttempts'>): void {
    this.current = { ...this.current, ...schedule };
  }

  async installReady(beforeQuitBackup: () => void): Promise<ActionResult> {
    if (this.current.status !== 'READY' || !this.current.downloadedFile || !this.latestManifest) {
      return { ok: false, message: 'No downloaded update is ready to install' };
    }
    const valid = await verifyInstallerChecksums(
      this.current.downloadedFile,
      this.latestManifest.sha512,
      this.latestManifest.sha256,
    );
    if (!valid) {
      this.current = { ...this.current, status: 'ERROR', error: 'Update file failed checksum verification' };
      return { ok: false, message: 'Update file failed checksum verification' };
    }
    try {
      await this.checkPublisher(this.current.downloadedFile);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.current = { ...this.current, status: 'ERROR', downloadedFile: null, error: message };
      return { ok: false, message };
    }
    beforeQuitBackup();
    const launch =
      this.options.launchInstaller ??
      ((exePath: string) => {
        const child = spawn(exePath, [...SILENT_UPDATE_ARGS], { detached: true, stdio: 'ignore', windowsHide: true });
        child.unref();
      });
    launch(this.current.downloadedFile);
    this.options.quitApp?.();
    return { ok: true };
  }
}

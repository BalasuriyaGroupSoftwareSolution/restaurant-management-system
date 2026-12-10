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
}

/**
 * Checks DineFlow Cloud for a newer POS Windows installer, downloads and
 * verifies its SHA-512 / SHA-256 checksum in the background, and only launches
 * the silent NSIS upgrade when the operator confirms (never mid-order).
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

  async checkAndDownload(apiUrl: string): Promise<ActionResult> {
    if (this.inflight) return this.inflight;
    this.inflight = this.doCheckAndDownload(apiUrl).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async doCheckAndDownload(apiUrl: string): Promise<ActionResult> {
    this.current = { ...this.current, status: 'CHECKING', error: null };
    try {
      const manifest = await this.options.cloud.latestUpdate(apiUrl);
      const checkedAt = new Date(this.now()).toISOString();
      if (!manifest || !isNewerVersion(manifest.version, this.options.currentVersion)) {
        this.latestManifest = null;
        this.current = {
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
        this.current = {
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
      rmSync(targetPath, { force: true });
      renameSync(partPath, targetPath);

      this.current = {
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
    beforeQuitBackup();
    const launch =
      this.options.launchInstaller ??
      ((exePath: string) => {
        const child = spawn(exePath, ['/S'], { detached: true, stdio: 'ignore' });
        child.unref();
      });
    launch(this.current.downloadedFile);
    this.options.quitApp?.();
    return { ok: true };
  }
}

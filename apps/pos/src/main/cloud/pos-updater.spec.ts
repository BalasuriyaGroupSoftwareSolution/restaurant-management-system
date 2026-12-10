import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CloudClient } from './cloud-client.js';
import { isNewerVersion, PosUpdater } from './pos-updater.js';

describe('PosUpdater', () => {
  it('compares semver correctly', () => {
    expect(isNewerVersion('0.2.0', '0.1.0')).toBe(true);
    expect(isNewerVersion('0.10.0', '0.2.0')).toBe(true);
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.1.0', '0.2.0')).toBe(false);
  });

  it('downloads, verifies SHA-512 & SHA-256, backs up before launch, and refuses corrupted downloads', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dineflow-updater-test-'));
    const payload = Buffer.from('FAKE-NSIS-INSTALLER-BINARY-v0.2.0');
    const sha512 = createHash('sha512').update(payload).digest('base64');
    const sha256 = createHash('sha256').update(payload).digest('hex');

    let badHash = false;
    const server = createServer((req, res) => {
      if (req.url === '/pos-updates/latest') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            version: '0.2.0',
            channel: 'stable',
            fileName: 'DineFlow-POS-Setup-0.2.0.exe',
            downloadUrl: `${baseUrl}/downloads/DineFlow-POS-Setup-0.2.0.exe`,
            sha512: badHash ? 'tampered-hash==' : sha512,
            sha256,
            sizeBytes: payload.length,
            releaseNotes: 'Performance improvements',
            mandatory: false,
            publishedAt: '2026-12-10T00:00:00.000Z',
          }),
        );
        return;
      }
      if (req.url === '/downloads/DineFlow-POS-Setup-0.2.0.exe') {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
        res.end(payload);
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1) Refuses corrupted/tampered installer
      badHash = true;
      const updaterBad = new PosUpdater({ updateDir: join(dir, 'bad'), currentVersion: '0.1.0', cloud: new CloudClient() });
      const badRes = await updaterBad.checkAndDownload(baseUrl);
      expect(badRes.ok).toBe(false);
      expect(updaterBad.state().status).toBe('ERROR');
      expect(updaterBad.state().error).toMatch(/checksum/i);

      // 2) Downloads valid installer, backs up DB, launches installer, and quits app
      badHash = false;
      const launched: string[] = [];
      const backup = vi.fn();
      const quit = vi.fn();
      const updater = new PosUpdater({
        updateDir: join(dir, 'good'),
        currentVersion: '0.1.0',
        cloud: new CloudClient(),
        launchInstaller: (p) => launched.push(p),
        quitApp: quit,
      });

      const okRes = await updater.checkAndDownload(baseUrl);
      expect(okRes).toEqual({ ok: true });
      expect(updater.state()).toMatchObject({ status: 'READY', availableVersion: '0.2.0' });
      expect(readFileSync(updater.state().downloadedFile!).equals(payload)).toBe(true);

      const installRes = await updater.installReady(backup);
      expect(installRes).toEqual({ ok: true });
      expect(backup).toHaveBeenCalledTimes(1);
      expect(launched).toHaveLength(1);
      expect(quit).toHaveBeenCalledTimes(1);
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

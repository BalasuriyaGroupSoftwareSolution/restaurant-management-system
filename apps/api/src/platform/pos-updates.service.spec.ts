import { describe, it, expect } from 'vitest';
import { compareSemver, PosUpdatesService } from './pos-updates.service.js';
import type { PosReleaseEntity } from './entities/pos-release.entity.js';

function release(partial: Partial<Omit<PosReleaseEntity, 'generateId'>>): PosReleaseEntity {
  return {
    id: 'rel000000001',
    createdAt: new Date('2026-12-10T00:00:00Z'),
    updatedAt: new Date('2026-12-10T00:00:00Z'),
    version: '0.1.0',
    channel: 'stable',
    fileName: 'DineFlow-POS-Setup-0.1.0.exe',
    downloadUrl: 'https://releases.example.com/DineFlow-POS-Setup-0.1.0.exe',
    sha512: 'abc123==',
    sha256: null,
    sizeBytes: 1024,
    releaseNotes: null,
    mandatory: false,
    active: true,
    publishedAt: new Date('2026-12-10T00:00:00Z'),
    publishedByUserId: null,
    generateId() {},
    ...partial,
  };
}

describe('PosUpdatesService', () => {
  it('compares semver versions numerically (0.10.0 > 0.2.0)', () => {
    expect(compareSemver('0.10.0', '0.2.0')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.0.0-rc.1')).toBeGreaterThan(0);
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0);
  });

  it('returns the highest active semver release and valid latest.yml', async () => {
    const repo = {
      find: async () => [
        release({ id: 'r1', version: '0.2.0', publishedAt: new Date('2026-12-09T00:00:00Z') }),
        release({ id: 'r2', version: '0.10.0', fileName: 'DineFlow-POS-Setup-0.10.0.exe', downloadUrl: 'https://releases.example.com/0.10.0.exe', sha512: 'hash512==', sizeBytes: 55000000, releaseNotes: 'Auto-update support' }),
      ],
    };
    const svc = new PosUpdatesService(repo as never, {} as never);
    const latest = await svc.latest('stable');
    expect(latest?.version).toBe('0.10.0');

    const yml = await svc.latestYaml('stable');
    expect(yml).toContain('version: "0.10.0"');
    expect(yml).toContain('sha512: "hash512=="');
    expect(yml).toContain('size: 55000000');
  });
});

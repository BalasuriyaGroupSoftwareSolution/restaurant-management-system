import { describe, it, expect } from 'vitest';
import { compareSemver, inRollout, PosUpdatesService, rolloutBucket } from './pos-updates.service.js';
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
    rolloutPercent: 100,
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

  it('puts each till in a fixed rollout bucket, so raising the share only adds tills', () => {
    const tills = Array.from({ length: 1000 }, (_, i) => `term${String(i).padStart(8, '0')}`);
    const r = { id: 'rel000000042', rolloutPercent: 10 };
    expect(rolloutBucket(r.id, tills[0]!)).toBe(rolloutBucket(r.id, tills[0]!));
    const at10 = tills.filter((t) => inRollout(r, t));
    const at50 = tills.filter((t) => inRollout({ ...r, rolloutPercent: 50 }, t));
    expect(at10.length).toBeGreaterThan(60);
    expect(at10.length).toBeLessThan(140);
    expect(at10.every((t) => at50.includes(t))).toBe(true);
    expect(tills.every((t) => inRollout({ ...r, rolloutPercent: 100 }, t))).toBe(true);
    expect(tills.some((t) => inRollout({ ...r, rolloutPercent: 0 }, t))).toBe(false);
    // Without a till id, only a release at 100% is offered.
    expect(inRollout(r, null)).toBe(false);
  });

  it('gives tills outside a staged rollout the previous release', async () => {
    const repo = {
      find: async () => [
        release({ id: 'r1', version: '0.2.0', publishedAt: new Date('2026-12-09T00:00:00Z') }),
        release({ id: 'r2', version: '0.3.0', rolloutPercent: 25 }),
      ],
    };
    const svc = new PosUpdatesService(repo as never, {} as never);
    const tills = Array.from({ length: 200 }, (_, i) => `till${i}`);
    const versions = await Promise.all(tills.map(async (t) => (await svc.latest('stable', t))?.version));
    expect(versions.filter((v) => v === '0.3.0').length).toBeGreaterThan(20);
    expect(versions.filter((v) => v === '0.2.0').length).toBeGreaterThan(100);
    expect(versions.every((v) => v === '0.2.0' || v === '0.3.0')).toBe(true);
    // A caller that does not say which till it is gets the fully rolled-out release.
    expect((await svc.latest('stable'))?.version).toBe('0.2.0');
  });
});

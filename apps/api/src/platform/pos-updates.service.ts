import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { PosReleaseSummary, PosUpdateManifest } from '@dineflow/shared-types';
import { PosReleaseEntity } from './entities/pos-release.entity.js';
import type { PlatformActor } from './platform-admin.guard.js';
import type { CreatePosReleaseDto, UpdatePosReleaseDto } from './platform.dto.js';

/** Compares two semver strings (e.g. "0.10.0" vs "0.2.0"). Returns >0 if a > b. */
export function compareSemver(a: string, b: string): number {
  const [aCore, aPre] = a.split('-', 2);
  const [bCore, bPre] = b.split('-', 2);
  const aParts = aCore!.split('.').map(Number);
  const bParts = bCore!.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (aParts[i] ?? 0) - (bParts[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (!aPre && bPre) return 1;
  if (aPre && !bPre) return -1;
  return (aPre ?? '').localeCompare(bPre ?? '');
}

function toSummary(r: PosReleaseEntity): PosReleaseSummary {
  return {
    id: r.id,
    version: r.version,
    channel: r.channel,
    fileName: r.fileName,
    downloadUrl: r.downloadUrl,
    sha512: r.sha512,
    sha256: r.sha256,
    sizeBytes: r.sizeBytes,
    releaseNotes: r.releaseNotes,
    mandatory: r.mandatory,
    active: r.active,
    publishedAt: r.publishedAt.toISOString(),
  };
}

function toManifest(r: PosReleaseEntity): PosUpdateManifest {
  return {
    version: r.version,
    channel: r.channel,
    fileName: r.fileName,
    downloadUrl: r.downloadUrl,
    sha512: r.sha512,
    sha256: r.sha256,
    sizeBytes: r.sizeBytes,
    releaseNotes: r.releaseNotes,
    mandatory: r.mandatory,
    publishedAt: r.publishedAt.toISOString(),
  };
}

function yamlStr(value: string): string {
  return JSON.stringify(value);
}

/**
 * Manages POS Windows installer releases for till auto-update and tracks
 * which appVersion each paired till is running.
 */
@Injectable()
export class PosUpdatesService {
  constructor(
    @InjectRepository(PosReleaseEntity)
    private readonly repo: Repository<PosReleaseEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async latest(channel = 'stable'): Promise<PosUpdateManifest | null> {
    const active = await this.repo.find({ where: { channel, active: true } });
    if (!active.length) return null;
    active.sort((a, b) => compareSemver(b.version, a.version) || b.publishedAt.getTime() - a.publishedAt.getTime());
    return toManifest(active[0]!);
  }

  /** Standard electron-builder generic feed YAML (latest.yml). */
  async latestYaml(channel = 'stable'): Promise<string | null> {
    const release = await this.latest(channel);
    if (!release) return null;
    const lines = [
      `version: ${yamlStr(release.version)}`,
      'files:',
      `  - url: ${yamlStr(release.downloadUrl)}`,
      `    sha512: ${yamlStr(release.sha512)}`,
      ...(release.sizeBytes ? [`    size: ${release.sizeBytes}`] : []),
      `path: ${yamlStr(release.downloadUrl)}`,
      `sha512: ${yamlStr(release.sha512)}`,
      `releaseDate: ${yamlStr(release.publishedAt)}`,
      ...(release.releaseNotes ? [`releaseNotes: ${yamlStr(release.releaseNotes)}`] : []),
    ];
    return `${lines.join('\n')}\n`;
  }

  async listReleases(): Promise<PosReleaseSummary[]> {
    const rows = await this.repo.find({ order: { publishedAt: 'DESC', createdAt: 'DESC' } });
    rows.sort((a, b) => compareSemver(b.version, a.version) || b.publishedAt.getTime() - a.publishedAt.getTime());
    return rows.map(toSummary);
  }

  async publishRelease(actor: PlatformActor, dto: CreatePosReleaseDto): Promise<PosReleaseSummary> {
    const channel = (dto.channel ?? 'stable').trim().toLowerCase();
    const existing = await this.repo.findOne({ where: { version: dto.version.trim(), channel } });
    if (existing) {
      throw new ConflictException(`POS release ${dto.version} (${channel}) already exists`);
    }
    const created = await this.repo.save(
      this.repo.create({
        version: dto.version.trim(),
        channel,
        fileName: dto.fileName.trim(),
        downloadUrl: dto.downloadUrl.trim(),
        sha512: dto.sha512.trim(),
        sha256: dto.sha256?.trim().toLowerCase() || null,
        sizeBytes: dto.sizeBytes ?? null,
        releaseNotes: dto.releaseNotes?.trim() || null,
        mandatory: dto.mandatory ?? false,
        active: true,
        publishedAt: new Date(),
        publishedByUserId: actor.userId,
      }),
    );
    return toSummary(created);
  }

  async updateRelease(id: string, dto: UpdatePosReleaseDto): Promise<PosReleaseSummary> {
    const release = await this.repo.findOne({ where: { id } });
    if (!release) throw new NotFoundException('POS release not found');
    if (dto.active !== undefined) release.active = dto.active;
    if (dto.mandatory !== undefined) release.mandatory = dto.mandatory;
    if (dto.releaseNotes !== undefined) release.releaseNotes = dto.releaseNotes.trim() || null;
    return toSummary(await this.repo.save(release));
  }

  /** Shows which POS app versions are currently running across all restaurants. */
  async fleetStatus(): Promise<{
    latestVersion: string | null;
    tills: {
      id: string;
      tenantId: string;
      tenantName: string;
      branchCode: string;
      code: string;
      name: string;
      status: string;
      appVersion: string | null;
      lastSeenAt: string | null;
    }[];
  }> {
    const [latest, tills] = await Promise.all([
      this.latest('stable'),
      this.dataSource.query(
        `SELECT x.id, x."tenantId", t.name AS "tenantName", b.code AS "branchCode",
                x.code, x.name, x.status, x."appVersion", x."lastSeenAt"
           FROM terminal x
           JOIN tenant t ON t.id = x."tenantId"
           JOIN branch b ON b.id = x."branchId"
          WHERE x.status IN ('ACTIVE', 'UNPAIRED')
          ORDER BY t.name, b.code, x.code
          LIMIT 500`,
      ),
    ]);
    return { latestVersion: latest?.version ?? null, tills };
  }
}

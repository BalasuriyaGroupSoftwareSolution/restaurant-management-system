import { createHash } from 'node:crypto';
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

/**
 * Which rollout bucket (0-99) a till falls in for one release. The same till
 * always gets the same bucket for the same release, so raising the rollout
 * from 10% to 50% only adds tills; nobody who already has it is dropped.
 */
export function rolloutBucket(releaseId: string, terminalId: string): number {
  return createHash('sha256').update(`${releaseId}:${terminalId}`).digest().readUInt32BE(0) % 100;
}

/** Whether a till is offered this release. Without a till id, only fully rolled-out releases count. */
export function inRollout(release: Pick<PosReleaseEntity, 'id' | 'rolloutPercent'>, terminalId?: string | null): boolean {
  const percent = release.rolloutPercent ?? 100;
  if (percent >= 100) return true;
  if (percent <= 0 || !terminalId) return false;
  return rolloutBucket(release.id, terminalId) < percent;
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
    rolloutPercent: r.rolloutPercent ?? 100,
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
    rolloutPercent: r.rolloutPercent ?? 100,
    publishedAt: r.publishedAt.toISOString(),
  };
}

interface FleetTill {
  id: string;
  tenantId: string;
  tenantName: string;
  branchCode: string;
  code: string;
  name: string;
  status: string;
  appVersion: string | null;
  lastSeenAt: string | null;
  offeredLatest: boolean;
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

  /**
   * The newest active release this till is offered. A release still being
   * rolled out is skipped for tills outside its share, which then get the
   * newest release they are in (usually the previous version).
   */
  async latest(channel = 'stable', terminalId?: string | null): Promise<PosUpdateManifest | null> {
    const active = await this.repo.find({ where: { channel, active: true } });
    active.sort((a, b) => compareSemver(b.version, a.version) || b.publishedAt.getTime() - a.publishedAt.getTime());
    const offered = active.find((release) => inRollout(release, terminalId));
    return offered ? toManifest(offered) : null;
  }

  /** The newest active release, whatever its rollout (shown on the platform page). */
  private async newestActive(channel = 'stable'): Promise<PosReleaseEntity | null> {
    const active = await this.repo.find({ where: { channel, active: true } });
    active.sort((a, b) => compareSemver(b.version, a.version) || b.publishedAt.getTime() - a.publishedAt.getTime());
    return active[0] ?? null;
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
        rolloutPercent: dto.rolloutPercent ?? 100,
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
    if (dto.rolloutPercent !== undefined) release.rolloutPercent = dto.rolloutPercent;
    if (dto.releaseNotes !== undefined) release.releaseNotes = dto.releaseNotes.trim() || null;
    return toSummary(await this.repo.save(release));
  }

  /** Shows which POS app versions are currently running across all restaurants. */
  async fleetStatus(): Promise<{
    latestVersion: string | null;
    latestRolloutPercent: number | null;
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
      offeredLatest: boolean;
    }[];
  }> {
    const [latest, tills] = await Promise.all([
      this.newestActive('stable'),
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
    return {
      latestVersion: latest?.version ?? null,
      latestRolloutPercent: latest ? (latest.rolloutPercent ?? 100) : null,
      tills: (tills as Omit<FleetTill, 'offeredLatest'>[]).map((till) => ({
        ...till,
        // Whether this till is in the newest release's rollout share (so it should update to it).
        offeredLatest: latest ? inRollout(latest, till.id) : false,
      })),
    };
  }
}

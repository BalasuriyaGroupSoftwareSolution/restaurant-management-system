import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip, gzipSync } from 'node:zlib';
import { DataSource, Repository } from 'typeorm';
import {
  DatabaseBackupStatus,
  DatabaseBackupTrigger,
  type BackupSettingsSummary,
  type DatabaseBackupSummary,
} from '@dineflow/shared-types';
import { StorageService } from '../storage/storage.service.js';
import { DatabaseBackupEntity } from './entities/database-backup.entity.js';
import { PlatformNotifier } from './platform-notifier.service.js';

export const BACKUP_ENV = {
  ENABLED: 'BACKUP_ENABLED',
  RETENTION_DAYS: 'BACKUP_RETENTION_DAYS',
  PREFIX: 'BACKUP_PREFIX',
  PG_DUMP_PATH: 'PG_DUMP_PATH',
} as const;

export function readBackupSettings(get: (key: string) => string | undefined): BackupSettingsSummary {
  const isProd = get('NODE_ENV') === 'production';
  const rawEnabled = get(BACKUP_ENV.ENABLED)?.trim().toLowerCase();
  const enabled = rawEnabled === 'true' ? true : rawEnabled === 'false' ? false : isProd;

  const rawRetention = get(BACKUP_ENV.RETENTION_DAYS)?.trim();
  const retentionDays = rawRetention ? Number(rawRetention) : 30;
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    throw new Error(`${BACKUP_ENV.RETENTION_DAYS} must be a whole number from 1 to 3650, got "${rawRetention}"`);
  }

  const prefix = (get(BACKUP_ENV.PREFIX) ?? 'backups').trim().replace(/^\/+|\/+$/g, '') || 'backups';
  return {
    enabled,
    retentionDays,
    schedule: '0 1 * * *',
    timeZone: 'Asia/Colombo',
    prefix,
  };
}

function toSummary(b: DatabaseBackupEntity): DatabaseBackupSummary {
  return {
    id: b.id,
    status: b.status,
    trigger: b.trigger,
    method: b.method,
    databaseKey: b.databaseKey,
    databaseBytes: b.databaseBytes,
    databaseSha256: b.databaseSha256,
    documentsKey: b.documentsKey,
    documentsBytes: b.documentsBytes,
    documentsSha256: b.documentsSha256,
    taxDocumentCount: b.taxDocumentCount,
    durationMs: b.durationMs,
    prunedCount: b.prunedCount,
    error: b.error,
    createdAt: b.createdAt.toISOString(),
  };
}

export interface DumpResult {
  method: 'pg_dump' | 'logical';
  ext: string;
  filePath: string;
  bytes: number;
  sha256: string;
}

/**
 * Automated daily PostgreSQL and tax-document backups to S3-compatible storage,
 * with configurable retention and restore download URLs for Balasuriya Group.
 */
@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly storage: StorageService,
    private readonly notifier: PlatformNotifier,
    @InjectRepository(DatabaseBackupEntity)
    private readonly repo: Repository<DatabaseBackupEntity>,
  ) {}

  settings(): BackupSettingsSummary {
    return readBackupSettings((key) => this.config.get<string>(key));
  }

  async listBackups(): Promise<DatabaseBackupSummary[]> {
    const rows = await this.repo.find({ order: { createdAt: 'DESC' }, take: 100 });
    return rows.map(toSummary);
  }

  async runScheduledBackup(): Promise<DatabaseBackupSummary | null> {
    const s = this.settings();
    if (!s.enabled) {
      this.logger.debug('Automated backup skipped because BACKUP_ENABLED is false.');
      return null;
    }
    return this.runBackup(DatabaseBackupTrigger.SCHEDULED, null);
  }

  async runBackup(trigger: DatabaseBackupTrigger, actorUserId: string | null): Promise<DatabaseBackupSummary> {
    if (this.running) {
      throw new ConflictException('A cloud backup is already running');
    }
    this.running = true;
    const startedAt = Date.now();
    const s = this.settings();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const workDir = mkdtempSync(join(tmpdir(), 'dineflow-backup-'));

    try {
      const dbDump = await this.dumpDatabase(workDir);
      const databaseKey = `${s.prefix}/db/dineflow-db-${stamp}.${dbDump.ext}`;
      await this.storage.putObject(databaseKey, createReadStream(dbDump.filePath), 'application/gzip', dbDump.bytes);

      const docs = await this.exportDocumentsArchive();
      const documentsKey = `${s.prefix}/documents/dineflow-documents-${stamp}.json.gz`;
      await this.storage.putObject(documentsKey, docs.buffer, 'application/gzip', docs.buffer.length);

      const prunedCount = await this.pruneOldBackups(s.prefix, s.retentionDays);

      const record = await this.repo.save(
        this.repo.create({
          status: DatabaseBackupStatus.COMPLETED,
          trigger,
          method: dbDump.method,
          databaseKey,
          databaseBytes: dbDump.bytes,
          databaseSha256: dbDump.sha256,
          documentsKey,
          documentsBytes: docs.buffer.length,
          documentsSha256: docs.sha256,
          taxDocumentCount: docs.taxDocumentCount,
          durationMs: Date.now() - startedAt,
          prunedCount,
          error: null,
          triggeredByUserId: actorUserId,
        }),
      );
      this.logger.log(
        `Cloud backup completed (${dbDump.method}, DB ${dbDump.bytes} bytes, ${docs.taxDocumentCount} tax docs, pruned ${prunedCount})`,
      );
      return toSummary(record);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Cloud backup failed: ${message}`, error instanceof Error ? error.stack : undefined);
      const failed = await this.repo.save(
        this.repo.create({
          status: DatabaseBackupStatus.FAILED,
          trigger,
          method: 'pg_dump',
          databaseKey: null,
          databaseBytes: null,
          databaseSha256: null,
          documentsKey: null,
          documentsBytes: null,
          documentsSha256: null,
          taxDocumentCount: 0,
          durationMs: Date.now() - startedAt,
          prunedCount: 0,
          error: message.slice(0, 1000),
          triggeredByUserId: actorUserId,
        }),
      );
      if (trigger === DatabaseBackupTrigger.SCHEDULED) {
        await this.notifier.alertSuperAdmins('Scheduled cloud backup failed', [
          `The automated daily PostgreSQL and tax document backup failed at ${new Date().toISOString()}.`,
          `Error: ${message}`,
          `Open Platform > Backups to inspect and trigger a manual backup.`,
        ]);
      }
      return toSummary(failed);
    } finally {
      this.running = false;
      rmSync(workDir, { recursive: true, force: true });
    }
  }

  async getDownloadUrl(id: string, kind: 'db' | 'documents'): Promise<{ url: string; fileName: string }> {
    const backup = await this.repo.findOne({ where: { id } });
    if (!backup) throw new NotFoundException('Backup not found');
    const key = kind === 'documents' ? backup.documentsKey : backup.databaseKey;
    if (!key) throw new NotFoundException(`No ${kind} archive was recorded for this backup`);
    const fileName = key.split('/').pop() ?? `${kind}-backup.gz`;
    const url = await this.storage.generateDownloadUrl(key, fileName, 300);
    return { url, fileName };
  }

  private async dumpDatabase(workDir: string): Promise<DumpResult> {
    const pgDumpBin = this.config.get<string>(BACKUP_ENV.PG_DUMP_PATH)?.trim() || 'pg_dump';
    const sqlGzPath = join(workDir, 'db.sql.gz');
    try {
      await this.runPgDump(pgDumpBin, sqlGzPath);
      const bytes = statSync(sqlGzPath).size;
      const sha256 = await sha256File(sqlGzPath);
      return { method: 'pg_dump', ext: 'sql.gz', filePath: sqlGzPath, bytes, sha256 };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw error;
      }
      this.logger.warn('pg_dump binary not found on host; falling back to logical database snapshot.');
      const logicalPath = join(workDir, 'db.logical.json.gz');
      const buf = await this.dumpLogicalSnapshot();
      await pipeline(async function* () {
        yield buf;
      }, createWriteStream(logicalPath));
      const sha256 = createHash('sha256').update(buf).digest('hex');
      return { method: 'logical', ext: 'logical.json.gz', filePath: logicalPath, bytes: buf.length, sha256 };
    }
  }

  private runPgDump(pgDumpBin: string, outPath: string): Promise<void> {
    const host = this.config.getOrThrow<string>('DB_HOST');
    const port = this.config.getOrThrow<string>('DB_PORT');
    const user = this.config.getOrThrow<string>('DB_USERNAME');
    const password = this.config.getOrThrow<string>('DB_PASSWORD');
    const dbName = this.config.getOrThrow<string>('DB_NAME');
    const ssl = this.config.get<string>('DB_SSL') === 'true';

    return new Promise((resolve, reject) => {
      const child = spawn(pgDumpBin, ['--no-owner', '--no-acl', '-h', host, '-p', String(port), '-U', user, '-d', dbName], {
        env: {
          ...process.env,
          PGPASSWORD: password,
          ...(ssl ? { PGSSLMODE: 'require' } : {}),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < 4000) stderr += chunk.toString('utf8');
      });

      const gzip = createGzip({ level: 6 });
      const out = createWriteStream(outPath);
      const pipePromise = pipeline(child.stdout, gzip, out);

      child.on('error', (err) => reject(err));
      child.on('close', async (code) => {
        try {
          await pipePromise;
        } catch (pipeErr) {
          return reject(pipeErr);
        }
        if (code !== 0) {
          return reject(new Error(`pg_dump exited with code ${code}: ${stderr.trim()}`));
        }
        resolve();
      });
    });
  }

  /** Pure-Node fallback when pg_dump is unavailable (e.g. Windows dev host without Postgres client tools). */
  private async dumpLogicalSnapshot(): Promise<Buffer> {
    const tables: { table_name: string }[] = await this.dataSource.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
    );
    const data: Record<string, unknown[]> = {};
    for (const { table_name } of tables) {
      if (!/^[a-zA-Z0-9_]+$/.test(table_name)) continue;
      data[table_name] = await this.dataSource.query(`SELECT * FROM "${table_name}"`);
    }
    const payload = JSON.stringify({
      format: 'dineflow-logical-backup-v1',
      createdAt: new Date().toISOString(),
      tables: data,
    });
    return gzipSync(Buffer.from(payload, 'utf8'), { level: 6 });
  }

  /**
   * Exports all issued tax documents, invoice requests, and RAMIS submission
   * records into a separate gzipped JSON archive for auditability and fast recovery.
   */
  private async exportDocumentsArchive(): Promise<{ buffer: Buffer; sha256: string; taxDocumentCount: number }> {
    const [documents, requests, ramis, ramisExceptions] = await Promise.all([
      this.dataSource.query(`SELECT * FROM tax_document ORDER BY "issuedAt", id`),
      this.dataSource.query(`SELECT * FROM invoice_request ORDER BY "createdAt", id`),
      this.dataSource.query(`SELECT * FROM ramis_transmission ORDER BY "createdAt", id`),
      this.dataSource.query(`SELECT * FROM ramis_exception ORDER BY "createdAt", id`),
    ]);
    const payload = JSON.stringify({
      format: 'dineflow-documents-backup-v1',
      createdAt: new Date().toISOString(),
      counts: {
        taxDocuments: documents.length,
        requests: requests.length,
        ramisSubmissions: ramis.length,
        ramisExceptions: ramisExceptions.length,
      },
      taxDocuments: documents,
      requests,
      ramisSubmissions: ramis,
      ramisExceptions,
    });
    const buffer = gzipSync(Buffer.from(payload, 'utf8'), { level: 6 });
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    return { buffer, sha256, taxDocumentCount: documents.length };
  }

  private async pruneOldBackups(prefix: string, retentionDays: number): Promise<number> {
    const cutoff = Date.now() - retentionDays * 86_400_000;
    const objects = await this.storage.listObjects(`${prefix}/`);
    let pruned = 0;
    for (const obj of objects) {
      if (obj.lastModified && obj.lastModified.getTime() < cutoff) {
        await this.storage.deleteFile(obj.key);
        pruned++;
      }
    }
    return pruned;
  }
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

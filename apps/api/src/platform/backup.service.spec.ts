import { describe, it, expect, vi } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { DatabaseBackupStatus, DatabaseBackupTrigger } from '@dineflow/shared-types';
import { BackupService, readBackupSettings } from './backup.service.js';

describe('readBackupSettings', () => {
  it('defaults to disabled in development and enabled in production', () => {
    expect(readBackupSettings((k) => ({ NODE_ENV: 'development' }[k])).enabled).toBe(false);
    expect(readBackupSettings((k) => ({ NODE_ENV: 'production' }[k])).enabled).toBe(true);
    expect(readBackupSettings((k) => ({ NODE_ENV: 'development', BACKUP_ENABLED: 'true' }[k])).enabled).toBe(true);
  });

  it('validates retentionDays', () => {
    expect(readBackupSettings((k) => ({ BACKUP_RETENTION_DAYS: '14' }[k])).retentionDays).toBe(14);
    expect(() => readBackupSettings((k) => ({ BACKUP_RETENTION_DAYS: '0' }[k]))).toThrow(/BACKUP_RETENTION_DAYS/);
  });
});

describe('BackupService', () => {
  it('skips scheduled backup when disabled', async () => {
    const svc = new BackupService(
      {} as never,
      { get: (k: string) => (k === 'NODE_ENV' ? 'development' : undefined) } as never,
      {} as never,
      { alertSuperAdmins: vi.fn() } as never,
      {} as never,
    );
    expect(await svc.runScheduledBackup()).toBeNull();
  });

  it('uploads logical DB dump and tax-document archive to S3, prunes expired objects, and records COMPLETED', async () => {
    const uploaded = new Map<string, Buffer>();
    const deleted: string[] = [];
    const oldDate = new Date(Date.now() - 45 * 86_400_000);
    const freshDate = new Date();

    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('information_schema.tables')) return [{ table_name: 'tenant' }];
        if (sql.includes('FROM "tenant"')) return [{ id: 't1', name: 'Kottu Corner' }];
        if (sql.includes('FROM tax_document ')) return [{ id: 'doc1', documentNumber: '26DEC_BR1_00001' }];
        if (sql.includes('FROM tax_document_request')) return [];
        if (sql.includes('FROM ramis_submission')) return [];
        return [];
      }),
    };

    const config = {
      get: (k: string) =>
        ({
          NODE_ENV: 'production',
          BACKUP_ENABLED: 'true',
          BACKUP_RETENTION_DAYS: '30',
          BACKUP_PREFIX: 'backups',
          PG_DUMP_PATH: 'nonexistent-pg-dump-binary-for-unit-test',
        }[k]),
      getOrThrow: (k: string) => k,
    };

    const storage = {
      putObject: vi.fn(async (key: string, body: Buffer | AsyncIterable<Buffer>) => {
        if (Buffer.isBuffer(body)) {
          uploaded.set(key, body);
        } else {
          const chunks: Buffer[] = [];
          for await (const c of body) chunks.push(Buffer.from(c));
          uploaded.set(key, Buffer.concat(chunks));
        }
      }),
      listObjects: vi.fn(async () => [
        { key: 'backups/db/old.sql.gz', lastModified: oldDate, size: 10 },
        { key: 'backups/db/recent.sql.gz', lastModified: freshDate, size: 10 },
      ]),
      deleteFile: vi.fn(async (key: string) => {
        deleted.push(key);
      }),
    };

    const repo = {
      create: (v: Record<string, unknown>) => ({ id: 'bkp000000001', createdAt: new Date('2026-12-10T01:00:00Z'), ...v }),
      save: vi.fn(async (v: Record<string, unknown>) => v),
    };

    const notifier = { alertSuperAdmins: vi.fn() };
    const svc = new BackupService(dataSource as never, config as never, storage as never, notifier as never, repo as never);

    const res = await svc.runBackup(DatabaseBackupTrigger.MANUAL, 'user00000001');
    expect(res.status).toBe(DatabaseBackupStatus.COMPLETED);
    expect(res.method).toBe('logical');
    expect(res.taxDocumentCount).toBe(1);
    expect(res.prunedCount).toBe(1);
    expect(deleted).toEqual(['backups/db/old.sql.gz']);
    expect(res.databaseKey).toMatch(/^backups\/db\/dineflow-db-.*\.logical\.json\.gz$/);
    expect(res.documentsKey).toMatch(/^backups\/documents\/dineflow-documents-.*\.json\.gz$/);

    const docsArchive = JSON.parse(gunzipSync(uploaded.get(res.documentsKey!)!).toString('utf8'));
    expect(docsArchive.counts.taxDocuments).toBe(1);
    expect(docsArchive.taxDocuments[0].documentNumber).toBe('26DEC_BR1_00001');
    expect(notifier.alertSuperAdmins).not.toHaveBeenCalled();
  });
});

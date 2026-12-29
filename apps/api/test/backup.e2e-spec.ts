/**
 * The nightly backup against a real, migrated PostgreSQL. The unit test fakes
 * the database, so it cannot notice a table name that does not exist.
 *   $env:E2E_DATABASE="true"; pnpm --filter @dineflow/api test:e2e   (PowerShell)
 */
import type { INestApplication } from '@nestjs/common';
import { gunzipSync } from 'node:zlib';
import { DataSource } from 'typeorm';
import { DatabaseBackupStatus, DatabaseBackupTrigger } from '@dineflow/shared-types';
import { TenancyModule } from '../src/tenancy/tenancy.module.js';
import { CatalogModule } from '../src/catalog/catalog.module.js';
import { SyncModule } from '../src/sync/sync.module.js';
import { PlatformModule } from '../src/platform/platform.module.js';
import { BackupService } from '../src/platform/backup.service.js';
import { StorageService } from '../src/storage/storage.service.js';
import { createTestApp, makeUser, runE2e, setUpTenant } from './e2e-helpers.js';

runE2e('Cloud backup (e2e)', () => {
  let app: INestApplication;
  const uploaded = new Map<string, Buffer>();

  beforeAll(async () => {
    process.env.AWS_BUCKET_NAME ??= 'e2e-test-bucket';
    process.env.AWS_ENDPOINT ??= 'http://127.0.0.1:7030';
    process.env.AWS_FORCE_PATH_STYLE ??= 'true';
    process.env.AWS_REGION ??= 'us-east-1';
    process.env.AWS_ACCESS_KEY ??= 'e2e-access-key';
    process.env.AWS_SECRET_KEY ??= 'e2e-secret-key-16ch';
    // No pg_dump on the test computer is needed: use the built-in snapshot.
    process.env.PG_DUMP_PATH = 'nonexistent-pg-dump-binary-for-e2e';
    app = await createTestApp([TenancyModule, CatalogModule, SyncModule, PlatformModule]);
    const storage = app.get(StorageService, { strict: false });
    vi.spyOn(storage, 'putObject').mockImplementation(async (key, body) => {
      const chunks: Buffer[] = [];
      if (Buffer.isBuffer(body)) chunks.push(body);
      else for await (const c of body as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
      uploaded.set(key, Buffer.concat(chunks));
    });
    vi.spyOn(storage, 'listObjects').mockResolvedValue([]);
    const owner = await makeUser(app, 'backup-owner@example.com');
    await setUpTenant(app, owner, 'Kottu Corner', 'KC1');
  });

  afterAll(async () => {
    delete process.env.PG_DUMP_PATH;
    await app?.close();
  });

  it('completes, and archives the database and the tax documents', async () => {
    const backup = await app.get(BackupService, { strict: false }).runBackup(DatabaseBackupTrigger.MANUAL, null);
    expect(backup).toMatchObject({ status: DatabaseBackupStatus.COMPLETED, error: null });

    const read = (part: string) => {
      const key = [...uploaded.keys()].find((k) => k.includes(part))!;
      return JSON.parse(gunzipSync(uploaded.get(key)!).toString('utf8'));
    };
    const tenants = await app.get(DataSource).query('SELECT id FROM tenant');
    expect(read('/db/').tables.tenant.map((t: { id: string }) => t.id)).toEqual(tenants.map((t: { id: string }) => t.id));
    expect(read('/documents/').counts).toEqual({ taxDocuments: 0, requests: 0, ramisSubmissions: 0, ramisExceptions: 0 });
  });
});

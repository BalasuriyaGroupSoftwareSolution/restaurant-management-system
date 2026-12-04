import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { ENV_KEYS } from '../config/env.keys.js';

const MIGRATION_LOCK_KEY = 727364821;

export function isMigrationsDisabled(configService: ConfigService): boolean {
  return configService.get<string>(ENV_KEYS.DB_SKIP_MIGRATIONS) === 'true';
}

@Injectable()
export class MigrationRunner implements OnApplicationBootstrap {
  private readonly logger = new Logger(MigrationRunner.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.configService.get<string>(ENV_KEYS.SEED_DB) === 'true') {
      return;
    }

    if (isMigrationsDisabled(this.configService)) {
      this.logger.log('DB_SKIP_MIGRATIONS=true, skipping migrations.');
      return;
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();

    try {
      this.logger.log('Waiting for migration lock.');
      await queryRunner.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
      this.logger.log('Migration lock acquired. Running pending migrations.');

      const ranMigrations = await this.dataSource.runMigrations();
      if (ranMigrations.length > 0) {
        ranMigrations.forEach((migration) => {
          this.logger.log(
            this.formatMigrationRunLog(this.formatMigrationName(migration)),
          );
        });
      } else {
        this.logger.log(this.formatNoPendingMigrationsLog());
      }
    } finally {
      await queryRunner.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
      await queryRunner.release();
      this.logger.log('Migration lock released.');
    }
  }

  private formatMigrationName(migration: {
    name?: string;
    timestamp?: number;
  }): string {
    return migration.timestamp
      ? `${migration.name ?? 'unknown'} (${migration.timestamp})`
      : migration.name ?? 'unknown';
  }

  private formatMigrationRunLog(migrationName: string): string {
    return `ran ${migrationName} migration.`;
  }

  private formatNoPendingMigrationsLog(): string {
    return 'found no pending migrations.';
  }
}

import type { DataSourceOptions } from 'typeorm';
import { ENTITIES } from './entities.js';
import { MIGRATIONS } from './migrations/index.js';

type EnvReader = (key: string) => string | undefined;

/**
 * Database settings shared by the Nest app (app.module.ts) and the TypeORM
 * CLI (data-source.ts), so both always see the same entities and migrations.
 *
 * `synchronize` is always off: the schema only changes through migrations,
 * which are reviewed in pull requests like any other code.
 */
export function buildDataSourceOptions(env: EnvReader): DataSourceOptions {
  const required = (key: string): string => {
    const value = env(key);
    if (value === undefined || value === '') {
      throw new Error(`Missing environment variable ${key}`);
    }
    return value;
  };

  return {
    type: 'postgres',
    host: required('DB_HOST'),
    port: Number(required('DB_PORT')),
    username: required('DB_USERNAME'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),
    ssl: env('DB_SSL') === 'true',
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsTableName: 'migrations',
    synchronize: false,
    migrationsRun: false,
  };
}

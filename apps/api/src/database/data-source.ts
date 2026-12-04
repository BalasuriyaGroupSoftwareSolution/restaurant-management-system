import 'reflect-metadata';
import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './data-source.options.js';

/**
 * Used only by the TypeORM CLI (pnpm migration:generate / migration:run).
 * Reads apps/api/.env, then the process environment.
 */
config({ quiet: true });

export default new DataSource(buildDataSourceOptions((key) => process.env[key]));

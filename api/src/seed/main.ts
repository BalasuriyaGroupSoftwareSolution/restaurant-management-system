process.env.TZ = 'UTC';
process.env.SEED_DB = 'true';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../app.module.js';
import { SeedService } from './seed.service.js';
import { extractOptions } from './seed.utils.js';

/**
 * Entry point for the standalone seeding application.
 * Bootstraps a NestJS application context to execute the SeedService.
 */
async function bootstrap() {
  if (process.env.NODE_ENV === 'production') {
    Logger.error(
      'CRITICAL: Cannot run standalone seed application in production mode!',
    );
    process.exit(1);
  }

  const args = process.argv.slice(2);
  const options = extractOptions(args);

  const app = await NestFactory.createApplicationContext(AppModule);
  const seedService = app.get(SeedService);
  await seedService.run(options);
  await app.close();
  process.exit(0);
}

bootstrap().catch((err) => {
  Logger.error('Seeding failed', err);
  process.exit(1);
});

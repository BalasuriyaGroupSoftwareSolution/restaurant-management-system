process.env.TZ = 'UTC';
import { NestFactory, Reflector } from '@nestjs/core';
import { ValidationPipe, ClassSerializerInterceptor, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { AppLogger } from './logger/app-logger.service.js';
import { createCorsOptions } from './config/cors.config.js';
import { getTrustProxySetting } from './config/proxy.config.js';
import { NullBytePipe } from './common/pipes/null-byte.pipe.js';
import { GlobalExceptionFilter } from './common/global-exception.filter.js';
import { ENV_KEYS } from './config/env.keys.js';
import { SeedService } from './seed/seed.service.js';
import { extractOptions } from './seed/seed.utils.js';
import { productionConfigProblems } from './config/production-check.js';

// Stage 12: refuse to start a live system on unsafe settings (development
// secrets, default database password, plain HTTP, RAMIS test double...).
function refuseUnsafeProduction() {
  const problems = productionConfigProblems(process.env);
  if (problems.length) {
    console.error(`Refusing to start in production:\n - ${problems.join('\n - ')}`);
    process.exit(1);
  }
}

async function bootstrap() {
  refuseUnsafeProduction();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });

  const appLogger = app.get(AppLogger);
  app.useLogger(appLogger);
  app.useGlobalFilters(new GlobalExceptionFilter(appLogger));

  const configService = app.get(ConfigService);

  // Again once .env is loaded, before migrations run or the port opens.
  refuseUnsafeProduction();

  // Run seeds if env is set: this is to support seeding in deployments
  if (configService.get(ENV_KEYS.SEED_DB) === 'true') {
    if (configService.get(ENV_KEYS.NODE_ENV) === 'production') {
      Logger.error(
        'CRITICAL: Database seeding is strictly forbidden in production environments!',
      );
      process.exit(1);
    }
    const args = process.argv.slice(2);
    const options = extractOptions(args);
    const seedService = app.get(SeedService);

    await seedService.run(options);
    await app.close();
    process.exit(0); // exit the process after seeding
  }

  app.set('trust proxy', getTrustProxySetting(configService));
  app.use(helmet());
  app.use((req: Request, res: Response, next: NextFunction) => {
    const cfIp = req.headers['cf-connecting-ip'];
    if (cfIp) {
      const clientIp = Array.isArray(cfIp) ? cfIp[0] : cfIp;
      Object.defineProperty(req, 'ip', {
        value: clientIp,
        writable: true,
        configurable: true,
      });
    }
    if (req.ip) {
      res.setHeader('x-client-ip', req.ip);
    }
    next();
  });
  app.enableCors(createCorsOptions(configService));
  // A till uploads up to 50 orders at once (POST /sync/push); the default 100 KB is too small.
  app.useBodyParser('json', { limit: '2mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '100kb' });

  app.useGlobalPipes(
    new NullBytePipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));

  app.use(cookieParser());
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  appLogger.log(`Application started on port ${port}`);
}

await bootstrap();

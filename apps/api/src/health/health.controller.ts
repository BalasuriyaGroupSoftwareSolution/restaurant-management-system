import { Controller, Get } from '@nestjs/common';
import {
  DiskHealthIndicator,
  HealthCheck,
  HealthCheckService,
  MemoryHealthIndicator,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import path from 'node:path';
import { HealthService } from './health.service.js';
import { Public } from '../auth/decorators/public.decorator.js';

const MAX_DATABASE_TIMEOUT = 300; // 300ms
const MAX_HEAP_SIZE = 750 * 1024 * 1024; // 750MB
const MAX_DISK_USAGE_PERCENT = 0.8; // 80%

@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly db: TypeOrmHealthIndicator,
    private readonly health: HealthCheckService,
    private readonly memory: MemoryHealthIndicator,
    private readonly disk: DiskHealthIndicator,
    private readonly healthService: HealthService,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    const diskPath = process.platform === 'win32' ? path.parse(process.cwd()).root : '/';

    return this.health.check([
      () => this.db.pingCheck('database', { timeout: MAX_DATABASE_TIMEOUT }),
      () => this.memory.checkHeap('memory_heap', MAX_HEAP_SIZE),
      () =>
        this.disk.checkStorage('storage', {
          thresholdPercent: MAX_DISK_USAGE_PERCENT,
          path: diskPath,
        }),
      () => this.healthService.checkRedis(),
      () => this.healthService.checkS3(),
    ]);
  }
}

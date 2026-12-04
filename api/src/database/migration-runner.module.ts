import { Module } from '@nestjs/common';
import { MigrationRunner } from './migration-runner.provider.js';

@Module({
  providers: [MigrationRunner],
})
export class MigrationRunnerModule {}

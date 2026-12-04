import { Controller, DefaultValuePipe, Get, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator.js';
import { DeviceAuthGuard } from '../tenancy/terminals/device-auth.guard.js';
import { CurrentTerminal } from '../tenancy/terminals/current-terminal.decorator.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { MAX_PULL_LIMIT, SyncService } from './sync.service.js';

/** Called by paired POS tills (device credentials, no user login). */
@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  /** Menu changes since the till's cursor. Call again while hasMore is true. */
  @Public()
  @UseGuards(DeviceAuthGuard)
  @Get('pull')
  pull(
    @CurrentTerminal() terminal: TerminalEntity,
    @Query('cursor') cursor: string | undefined,
    @Query('limit', new DefaultValuePipe(500), ParseIntPipe) limit: number,
  ) {
    return this.sync.pull(terminal, cursor, Math.min(Math.max(limit, 1), MAX_PULL_LIMIT));
  }
}

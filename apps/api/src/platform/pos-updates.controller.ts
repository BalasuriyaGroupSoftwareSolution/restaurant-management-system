import { Controller, Get, Header, NotFoundException, Query } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator.js';
import { PosUpdatesService } from './pos-updates.service.js';

/**
 * Public update feed polled by paired POS tills. Contains only release
 * metadata (version, installer download URL, SHA-512/SHA-256 checksum).
 */
@Controller('pos-updates')
export class PosUpdatesController {
  constructor(private readonly updates: PosUpdatesService) {}

  @Public()
  @Get('latest')
  async latest(@Query('channel') channel?: string, @Query('terminal') terminal?: string) {
    // `terminal` (the till's id) only decides whether a staged rollout includes this till.
    const terminalId = terminal && /^[A-Za-z0-9_-]{1,64}$/.test(terminal) ? terminal : null;
    return (await this.updates.latest(channel || 'stable', terminalId)) ?? null;
  }

  @Public()
  @Get('latest.yml')
  @Header('Content-Type', 'text/yaml; charset=utf-8')
  async latestYaml(@Query('channel') channel?: string) {
    const yaml = await this.updates.latestYaml(channel || 'stable');
    if (!yaml) throw new NotFoundException('No POS release published yet');
    return yaml;
  }
}

import { Body, Controller, Delete, Get, Headers, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsObject } from 'class-validator';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard, RATE_LIMITS } from '../common/throttle/actor-throttler.guard.js';
import { CurrentTerminal } from '../tenancy/terminals/current-terminal.decorator.js';
import { DeviceAuthGuard, DeviceWrite } from '../tenancy/terminals/device-auth.guard.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { CustomerDisplayService } from './customer-display.service.js';

export class CustomerViewDto {
  @IsObject() view!: Record<string, unknown>;
}

const bearer = (h?: string) => (h?.startsWith('Bearer ') ? h.slice(7) : undefined);

/** The till's side: connect a screen, and send what it shows. */
@Controller('terminals/me/customer-display')
@Public()
@UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
@DeviceWrite()
export class TillCustomerDisplayController {
  constructor(private readonly display: CustomerDisplayService) {}

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  connect(@CurrentTerminal() terminal: TerminalEntity) {
    return this.display.connect(terminal);
  }

  @Put()
  @Throttle(RATE_LIMITS.tillSync)
  push(@CurrentTerminal() terminal: TerminalEntity, @Body() dto: CustomerViewDto) {
    return this.display.push(terminal, dto.view);
  }

  @Delete()
  @HttpCode(204)
  async disconnect(@CurrentTerminal() terminal: TerminalEntity) {
    await this.display.disconnect(terminal);
  }
}

/** The screen's side: asks about once a second. */
@Controller('customer-display')
@Public()
@UseGuards(ActorThrottlerGuard)
export class CustomerDisplayController {
  constructor(private readonly display: CustomerDisplayService) {}

  @Get('view')
  @Throttle({ default: { limit: 180, ttl: 60_000 } })
  view(@Headers('authorization') auth?: string) {
    return this.display.view(bearer(auth));
  }
}

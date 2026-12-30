import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsString, Length } from 'class-validator';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard } from '../common/throttle/actor-throttler.guard.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { CurrentTerminal } from '../tenancy/terminals/current-terminal.decorator.js';
import { DeviceAuthGuard, DeviceWrite } from '../tenancy/terminals/device-auth.guard.js';
import { BranchMenuService } from './pricing/branch-menu.service.js';

export class SoldOutDto {
  @IsString()
  @Length(1, 36)
  productId!: string;

  @IsBoolean()
  soldOut!: boolean;
}

/** A till takes an item off its branch's menu when the kitchen runs out, and puts it back. */
@Controller('terminals/me/sold-out')
@Public()
@UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
@DeviceWrite()
export class TillSoldOutController {
  constructor(private readonly menu: BranchMenuService) {}

  @Post()
  @HttpCode(204)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async set(@CurrentTerminal() terminal: TerminalEntity, @Body() dto: SoldOutDto): Promise<void> {
    await this.menu.setSoldOut(terminal.tenantId, terminal.branchId, dto.productId, dto.soldOut);
  }
}

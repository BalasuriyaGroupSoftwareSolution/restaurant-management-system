import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard, RATE_LIMITS } from '../common/throttle/actor-throttler.guard.js';
import { DeviceAuthGuard, DeviceWrite } from '../tenancy/terminals/device-auth.guard.js';
import { CurrentTerminal } from '../tenancy/terminals/current-terminal.decorator.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { KitchenRelayService } from './kitchen-relay.service.js';

export class RelayPushDto {
  @IsArray() tickets!: unknown[];
}
export class ScreenDto {
  @IsOptional() @IsString() @MaxLength(40) name?: string;
}
export class BumpDto {
  @IsIn(['NEW', 'PREPARING', 'READY', 'DONE']) status!: string;
}

const bearer = (h?: string) => (h?.startsWith('Bearer ') ? h.slice(7) : undefined);

/** Kitchen screens through DineFlow Cloud: the branch hub's fallback when the shop network is down. */
@Controller()
export class KitchenRelayController {
  constructor(private readonly relay: KitchenRelayService) {}

  @Get('branches/:branchId/kitchen-screens')
  @TenantFeature([FeatureKey.KDS_BASIC], Permission.SETTINGS_MANAGE)
  screens(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.relay.screens(ctx, branchId);
  }

  @Post('branches/:branchId/kitchen-screens')
  @TenantFeature([FeatureKey.KDS_BASIC], Permission.SETTINGS_MANAGE)
  create(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: ScreenDto) {
    return this.relay.createScreen(ctx, branchId, dto.name ?? '');
  }

  @Delete('kitchen-screens/:id')
  @HttpCode(204)
  @TenantFeature([FeatureKey.KDS_BASIC], Permission.SETTINGS_MANAGE)
  async revoke(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.relay.revokeScreen(ctx, id);
  }

  /** A till's open kitchen tickets, every few seconds. */
  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @DeviceWrite()
  @Throttle(RATE_LIMITS.tillSync)
  @Put('terminals/me/kitchen-tickets')
  push(@CurrentTerminal() terminal: TerminalEntity, @Body() dto: RelayPushDto) {
    return this.relay.push(terminal, dto.tickets);
  }

  @Public()
  @UseGuards(ActorThrottlerGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('kitchen-screen/tickets')
  tickets(@Headers('authorization') auth: string | undefined, @Query('station') station?: string) {
    return this.relay.screenTickets(bearer(auth), station ? station.slice(0, 40) : undefined);
  }

  @Public()
  @UseGuards(ActorThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('kitchen-screen/stations')
  stations(@Headers('authorization') auth: string | undefined) {
    return this.relay.screenStations(bearer(auth));
  }

  @Public()
  @UseGuards(ActorThrottlerGuard)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('kitchen-screen/tickets/:id/status')
  @HttpCode(200)
  bump(@Headers('authorization') auth: string | undefined, @Param('id') id: string, @Body() dto: BumpDto) {
    return this.relay.screenBump(bearer(auth), id.slice(0, 64), dto.status);
  }
}

import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard, RATE_LIMITS } from '../common/throttle/actor-throttler.guard.js';
import {
  DeviceAuthGuard,
  DeviceWrite,
} from '../tenancy/terminals/device-auth.guard.js';
import { CurrentTerminal } from '../tenancy/terminals/current-terminal.decorator.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { TenantScoped } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { MAX_PULL_LIMIT, SyncService } from './sync.service.js';
import { SyncPushService } from './sync-push.service.js';
import { SyncPushDto } from './sync-push.dto.js';
import { CustomerSyncService } from './customer-sync.service.js';
import { CustomerSyncDto } from './customer-sync.dto.js';
import { PromotionCheckService } from '../promotions/promotion-check.service.js';

/** Called by paired POS tills (device credentials, no user login). */
@Controller('sync')
export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly pushes: SyncPushService,
    private readonly customers: CustomerSyncService,
    private readonly promotions: PromotionCheckService,
  ) {}

  /** Menu changes since the till's cursor. Call again while hasMore is true. */
  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillSync)
  @Get('pull')
  pull(
    @CurrentTerminal() terminal: TerminalEntity,
    @Query('cursor') cursor: string | undefined,
    @Query('limit', new DefaultValuePipe(500), ParseIntPipe) limit: number,
  ) {
    return this.sync.pull(
      terminal,
      cursor,
      Math.min(Math.max(limit, 1), MAX_PULL_LIMIT),
    );
  }

  /** Changes saved on the till (its outbox), oldest first. Safe to send again: retries are recognised by their idempotency key. */
  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillSync)
  @DeviceWrite()
  @Post('push')
  @HttpCode(200)
  push(@CurrentTerminal() terminal: TerminalEntity, @Body() dto: SyncPushDto) {
    return this.pushes.push(terminal, dto.events);
  }

  /** What the cloud already holds from this till. A till checks this after a backup restore. */
  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @Get('state')
  async state(@CurrentTerminal() terminal: TerminalEntity) {
    return { lastReceiptSeq: await this.pushes.lastReceiptSeq(terminal) };
  }

  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @Get('customers')
  customersForTill(@CurrentTerminal() terminal: TerminalEntity, @Query('since') since?: string) {
    return this.customers.list(terminal, since);
  }

  /** Approved promotions this till may apply, with how much each has been used (Stage 7). */
  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @Get('promotions')
  promotionsForTill(@CurrentTerminal() terminal: TerminalEntity) {
    return this.promotions.feed(terminal);
  }

  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @Get('customers/:id/summary')
  customerSummary(@CurrentTerminal() terminal: TerminalEntity, @Param('id') id: string) {
    return this.customers.summary(terminal, id);
  }

  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillWrite)
  @DeviceWrite()
  @Post('customers')
  @HttpCode(200)
  upsertCustomer(
    @CurrentTerminal() terminal: TerminalEntity,
    @Body() dto: CustomerSyncDto,
  ) {
    return this.customers.upsert(terminal, dto);
  }
}

/** Orders that tills have sent, for the dashboard. */
@Controller('branches/:branchId/orders')
export class BranchOrdersController {
  constructor(private readonly pushes: SyncPushService) {}

  @Get()
  @TenantScoped()
  list(
    @CurrentTenant() ctx: TenantContext,
    @Param('branchId') branchId: string,
    @Query('date') date?: string,
  ) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new BadRequestException('date must be YYYY-MM-DD');
    return this.pushes.listForBranch(ctx, branchId, date);
  }
}

/** Till shifts (cash drawer sessions) that tills have sent, for the dashboard. */
@Controller('branches/:branchId/shifts')
export class BranchShiftsController {
  constructor(private readonly pushes: SyncPushService) {}

  @Get()
  @TenantScoped()
  list(
    @CurrentTenant() ctx: TenantContext,
    @Param('branchId') branchId: string,
    @Query('date') date?: string,
  ) {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new BadRequestException('date must be YYYY-MM-DD');
    return this.pushes.shiftsForBranch(ctx, branchId, date);
  }
}

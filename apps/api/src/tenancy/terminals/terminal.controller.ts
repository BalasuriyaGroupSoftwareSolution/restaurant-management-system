import { Body, Controller, Get, Headers, HttpCode, Optional, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { instanceToPlain } from 'class-transformer';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { BRANCH_MANAGER_ROLES, TerminalStatus } from '@dineflow/shared-types';
import { Public } from '../../auth/decorators/public.decorator.js';
import { TenantScoped } from '../context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../context/current-tenant.decorator.js';
import type { TenantContext } from '../context/tenant-context.js';
import { TerminalService } from './terminal.service.js';
import { TerminalStaffService } from './terminal-staff.service.js';
import {
  CreateTerminalDto,
  DeactivateTerminalDto,
  PairTerminalDto,
  RenameTerminalDto,
  TerminalStaffSignInDto,
} from './terminal.dto.js';
import { DeviceAuthGuard } from './device-auth.guard.js';
import { ActorThrottlerGuard, RATE_LIMITS } from '../../common/throttle/actor-throttler.guard.js';
import { CurrentTerminal } from './current-terminal.decorator.js';
import type { TerminalEntity } from '../entities/terminal.entity.js';
import { EntitlementsService } from '../../entitlements/entitlements.service.js';
import { KitchenService } from '../../kitchen/kitchen.service.js';
import { TablesService } from '../../tables/tables.service.js';
import { ReservationsService } from '../../reservations/reservations.service.js';

@Controller('terminals')
export class TerminalController {
  constructor(
    private readonly service: TerminalService,
    private readonly staff: TerminalStaffService,
    @Optional() private readonly entitlements?: EntitlementsService,
    @Optional() private readonly kitchen?: KitchenService,
    @Optional() private readonly tables?: TablesService,
    @Optional() private readonly reservations?: ReservationsService,
  ) {}

  // ---- Called by the POS app (no user login) ----

  /** The POS sends the pairing code and gets its device secret. Rate limited. */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('pair')
  @HttpCode(200)
  pair(@Body() dto: PairTerminalDto) {
    return this.service.pair(dto);
  }

  /** Lets a paired POS check its credentials and read its own set-up. */
  @Public()
  @UseGuards(DeviceAuthGuard)
  @Get('me')
  async me(@CurrentTerminal() terminal: TerminalEntity, @Headers('x-dineflow-pos-version') appVersion?: string) {
    const saved = await this.service.recordAppVersion(terminal, appVersion);
    // The features the restaurant's plan and add-ons turn on, so the till shows only what it may use (e.g. vouchers).
    const features = this.entitlements ? await this.entitlements.enabledKeys(terminal.tenantId) : [];
    // Kitchen station names and target times for the kitchen screen (KDS).
    const kitchenStations = this.kitchen ? await this.kitchen.forTill(terminal.tenantId, terminal.branchId) : [];
    // Floor plans for the till's table view, while the plan includes tables.
    const floorPlans = this.tables && features.includes('tables.basic') ? await this.tables.forTill(terminal.tenantId, terminal.branchId) : [];
    // Bookings for the next 12 hours, so the Tables view can show reserved tables.
    const reservations = this.reservations && features.includes('reservations.basic') ? await this.reservations.forTill(terminal.tenantId, terminal.branchId) : [];
    return { ...instanceToPlain(saved), features, kitchenStations, floorPlans, reservations };
  }

  /** Staff and role permissions for offline PIN sign-in on this terminal. */
  @Public()
  @UseGuards(DeviceAuthGuard)
  @Get('me/staff')
  myStaff(@CurrentTerminal() terminal: TerminalEntity) {
    return this.staff.snapshot(terminal);
  }

  /** Browser cashiers need the active staff list but never need cached PIN hashes. */
  @Public()
  @UseGuards(DeviceAuthGuard)
  @Get('me/staff-directory')
  staffDirectory(@CurrentTerminal() terminal: TerminalEntity) {
    return this.staff.directory(terminal);
  }

  /** Verifies one cashier PIN without returning or persisting its bcrypt hash in the browser. */
  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.pinSignIn)
  @Post('me/staff/:staffId/sign-in')
  @HttpCode(200)
  signInStaff(
    @CurrentTerminal() terminal: TerminalEntity,
    @Param('staffId') staffId: string,
    @Body() dto: TerminalStaffSignInDto,
  ) {
    return this.staff.signIn(terminal, staffId, dto.pin);
  }

  // ---- Called from the dashboard by managers ----

  @Get()
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  list(@CurrentTenant() ctx: TenantContext, @Query('branchId') branchId?: string) {
    return this.service.list(ctx, branchId);
  }

  @Get(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.get(ctx, id);
  }

  @Post()
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateTerminalDto) {
    return this.service.create(ctx, dto);
  }

  @Patch(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  rename(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: RenameTerminalDto) {
    return this.service.rename(ctx, id, dto.name);
  }

  @Post(':id/pairing-code')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  issuePairingCode(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.issuePairingCode(ctx, id);
  }

  /** Take a terminal out of service, for example when it is replaced. */
  @Post(':id/disable')
  @HttpCode(200)
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  disable(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: DeactivateTerminalDto) {
    return this.service.deactivate(ctx, id, TerminalStatus.DISABLED, dto.reason);
  }

  /** Report a terminal lost or stolen. */
  @Post(':id/report-lost')
  @HttpCode(200)
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  reportLost(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: DeactivateTerminalDto) {
    return this.service.deactivate(ctx, id, TerminalStatus.LOST, dto.reason);
  }
}

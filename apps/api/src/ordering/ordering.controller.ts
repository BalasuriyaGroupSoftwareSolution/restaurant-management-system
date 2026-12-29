import { applyDecorators, Body, Controller, Delete, Get, Headers, HttpCode, Ip, Param, Post, Put, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { BRANCH_MANAGER_ROLES, FeatureKey, StaffRole } from '@dineflow/shared-types';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard, RATE_LIMITS } from '../common/throttle/actor-throttler.guard.js';
import { CaptchaGuard } from '../captcha/captcha.guard.js';
import { DeviceAuthGuard, DeviceWrite } from '../tenancy/terminals/device-auth.guard.js';
import { CurrentTerminal } from '../tenancy/terminals/current-terminal.decorator.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { OrderingService } from './ordering.service.js';
import { DeliveryService } from './delivery.service.js';
import { CustomerAccountService } from './customer-account.service.js';

import type { DeliveryStatus } from './ordering.entities.js';

/** Branch managers, with any one of the given modules (FeatureGuard needs all listed, so one each). */
const Managers = (feature: string, ...extra: StaffRole[]) =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES, ...extra]), SetMetadata(REQUIRED_FEATURES_KEY, [feature]), UseGuards(TenantContextGuard, FeatureGuard));
/** Managers and the cashiers who run the delivery board. */
const Dispatch = () =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES, StaffRole.CASHIER]), SetMetadata(REQUIRED_FEATURES_KEY, [FeatureKey.DELIVERY]), UseGuards(TenantContextGuard, FeatureGuard));

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const bearer = (h?: string) => (h?.startsWith('Bearer ') ? h.slice(7) : undefined);

export class LineChoiceDto {
  @Matches(ID) productId!: string;
  @IsOptional() @Matches(ID) variantId?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @Matches(ID, { each: true }) modifierIds?: string[];
  @IsInt() @Min(1) @Max(99) quantity!: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string | null;
}
export class PlaceDto {
  @IsIn(['DINE_IN', 'TAKEAWAY', 'DELIVERY']) channel!: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => LineChoiceDto) lines!: LineChoiceDto[];
  @IsOptional() @IsString() @MaxLength(120) customerName?: string | null;
  @IsOptional() @IsString() @MaxLength(30) customerPhone?: string | null;
  @IsOptional() @IsString() @MaxLength(300) deliveryAddress?: string | null;
  @IsOptional() @Matches(ID) deliveryZoneId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) tableLabel?: string | null;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
  @IsOptional() @IsISO8601() scheduledFor?: string | null;
  @IsOptional() @IsString() @MaxLength(40) voucherCode?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(10_000_000) usePoints?: number | null;
  /** Hidden field on the store page: a person leaves it empty. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  /** Read by CaptchaGuard; listed so the strict body check lets it through. */
  @IsOptional() @IsString() @MaxLength(4096) captchaToken?: string;
}
export class DevicePlaceDto extends PlaceDto {
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{8,40}$/) clientRef?: string;
  @IsOptional() @Matches(ID) staffId?: string;
  @IsOptional() @IsString() @MaxLength(8) pin?: string;
}
export class WaiterSignInDto {
  @Matches(ID) staffId!: string;
  @IsString() @MaxLength(8) pin!: string;
}
export class SettingsDto {
  @IsBoolean() onlineEnabled!: boolean;
  @IsBoolean() pickupEnabled!: boolean;
  @IsBoolean() deliveryEnabled!: boolean;
  @IsInt() @Min(0) minOrderMinor!: number;
  @IsInt() @Min(0) @Max(240) prepMinutes!: number;
  @IsOptional() @IsString() @MaxLength(300) customerNote?: string | null;
  @IsOptional() @IsBoolean() scheduledEnabled?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(30) maxDaysAhead?: number;
}
export class VoucherCheckDto {
  @IsString() @MaxLength(40) code!: string;
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => LineChoiceDto) lines!: LineChoiceDto[];
  /** For the service charge in the bill the voucher pays. */
  @IsOptional() @IsIn(['DINE_IN', 'TAKEAWAY', 'DELIVERY']) channel?: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
}
export class CodeRequestDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @IsString() @MaxLength(4096) captchaToken?: string;
}
export class VerifyDto {
  @IsEmail() @MaxLength(254) email!: string;
  @Matches(/^\d{6}$/) code!: string;
  @IsOptional() @IsString() @MaxLength(120) name?: string | null;
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @IsOptional() @IsBoolean() marketingConsent?: boolean;
}
export class AccountDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsBoolean() marketingConsent?: boolean;
}
export class DeviceDto {
  @IsIn(['KIOSK', 'WAITER']) kind!: 'KIOSK' | 'WAITER';
  @IsOptional() @IsString() @MaxLength(40) name?: string;
}
export class AcceptDto {
  @Matches(/^[A-Za-z0-9_-]{8,36}$/) posOrderId!: string;
  @IsString() @MaxLength(32) receiptNo!: string;
}
export class RejectDto {
  @IsString() @MaxLength(200) reason!: string;
}
export class ZoneDto {
  @IsString() @MaxLength(60) name!: string;
  @IsOptional() @IsString() @MaxLength(300) areas?: string | null;
  @IsInt() @Min(0) feeMinor!: number;
  @IsOptional() @IsInt() @Min(0) minOrderMinor?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class DriverDto {
  @IsString() @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @IsOptional() @Matches(ID) branchId?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class JobDto {
  @IsString() @MaxLength(32) receiptNo!: string;
  @IsOptional() @Matches(ID) zoneId?: string | null;
  @IsOptional() @IsInt() @Min(0) feeMinor?: number;
  @IsOptional() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @IsBoolean() paid?: boolean;
}
export class MoveDto {
  @IsIn(['WAITING', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'FAILED']) status!: DeliveryStatus;
  @IsOptional() @Matches(ID) driverId?: string | null;
  @IsOptional() @IsInt() @Min(0) collectedMinor?: number;
  @IsOptional() @IsString() @MaxLength(200) reason?: string | null;
}

/** Portal: online store settings, kiosks and waiter phones, and what came in. */
@Controller()
export class OrderingAdminController {
  constructor(private readonly ordering: OrderingService) {}

  @Get('branches/:branchId/ordering-settings')
  @Managers(FeatureKey.ONLINE_ORDERING)
  settings(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.ordering.settings(ctx, branchId);
  }

  @Put('branches/:branchId/ordering-settings')
  @Managers(FeatureKey.ONLINE_ORDERING)
  saveSettings(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: SettingsDto) {
    return this.ordering.saveSettings(ctx, branchId, dto);
  }

  /** Any manager may list; the plan check is on adding (kiosk.basic or waiter.basic). */
  @Get('branches/:branchId/ordering-devices')
  @UseGuards(TenantContextGuard)
  @SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES])
  devices(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.ordering.devices(ctx, branchId);
  }

  @Post('branches/:branchId/ordering-devices')
  @UseGuards(TenantContextGuard)
  @SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES])
  addDevice(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: DeviceDto) {
    return this.ordering.createDevice(ctx, branchId, dto.kind, dto.name ?? '');
  }

  @Delete('ordering-devices/:id')
  @HttpCode(204)
  @UseGuards(TenantContextGuard)
  @SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES])
  async removeDevice(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.ordering.revokeDevice(ctx, id);
  }

  @Get('branches/:branchId/incoming-orders')
  @UseGuards(TenantContextGuard)
  @SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES, StaffRole.CASHIER])
  incoming(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('date') date?: string) {
    return this.ordering.incomingForBranch(ctx, branchId, date && DATE.test(date) ? date : undefined);
  }
}

/** Tills take in the orders placed online, on kiosks and by waiters. */
@Controller('terminals/me/incoming-orders')
@Public()
@UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
@Throttle(RATE_LIMITS.tillSync)
export class TillIncomingController {
  constructor(private readonly ordering: OrderingService) {}

  @Get()
  list(@CurrentTerminal() terminal: TerminalEntity) {
    return this.ordering.forTill(terminal);
  }

  @Post(':id/accept')
  @DeviceWrite()
  @HttpCode(200)
  accept(@CurrentTerminal() terminal: TerminalEntity, @Param('id') id: string, @Body() dto: AcceptDto) {
    return this.ordering.accept(terminal, id.slice(0, 40), dto.posOrderId, dto.receiptNo);
  }

  @Post(':id/reject')
  @DeviceWrite()
  @HttpCode(204)
  async reject(@CurrentTerminal() terminal: TerminalEntity, @Param('id') id: string, @Body() dto: RejectDto) {
    await this.ordering.reject(terminal, id.slice(0, 40), dto.reason);
  }
}

/** The online store: no sign-in, rate limited, a hidden field and the captcha on the order itself. */
@Controller('public/order')
@Public()
@UseGuards(ActorThrottlerGuard)
export class PublicOrderingController {
  constructor(
    private readonly ordering: OrderingService,
    private readonly accounts: CustomerAccountService,
  ) {}

  @Get('track/:token')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  track(@Param('token') token: string) {
    return this.ordering.track(token);
  }

  // Customer accounts: an emailed code, no password.

  @Post('account/:slug/code')
  @HttpCode(200)
  @UseGuards(CaptchaGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  code(@Param('slug') slug: string, @Body() dto: CodeRequestDto) {
    return this.accounts.requestCode(slug, dto.email);
  }

  @Post('account/:slug/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verify(@Param('slug') slug: string, @Body() dto: VerifyDto) {
    return this.accounts.verify(slug, dto);
  }

  @Get('account/:slug')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  me(@Param('slug') slug: string, @Headers('authorization') auth?: string) {
    return this.accounts.me(slug, bearer(auth));
  }

  @Put('account/:slug')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  updateAccount(@Param('slug') slug: string, @Headers('authorization') auth: string | undefined, @Body() dto: AccountDto) {
    return this.accounts.update(slug, bearer(auth), dto);
  }

  @Post('account/:slug/sign-out')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  signOut(@Param('slug') slug: string, @Headers('authorization') auth?: string) {
    return this.accounts.signOut(slug, bearer(auth));
  }

  @Post(':slug/:branchCode/voucher-check')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async voucherCheck(@Param('slug') slug: string, @Param('branchCode') branchCode: string, @Body() dto: VoucherCheckDto, @Ip() ip: string, @Headers('authorization') auth?: string) {
    const who = await this.accounts.session(slug, bearer(auth), false);
    return this.ordering.publicVoucherCheck(slug, branchCode, dto, who?.customer.id ?? ip, who?.customer ?? null);
  }

  @Get(':slug/:branchCode')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  store(@Param('slug') slug: string, @Param('branchCode') branchCode: string) {
    return this.ordering.publicStore(slug, branchCode);
  }

  @Post(':slug/:branchCode/orders')
  @UseGuards(CaptchaGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async place(@Param('slug') slug: string, @Param('branchCode') branchCode: string, @Body() dto: PlaceDto, @Ip() ip: string, @Headers('authorization') auth?: string) {
    if (dto.website) return { number: null, trackingToken: null, totalMinor: 0, deliveryFeeMinor: 0, prepMinutes: 0 }; // a bot
    const who = await this.accounts.session(slug, bearer(auth), false);
    return this.ordering.publicPlace(slug, branchCode, dto, who?.customer ?? null, who?.customer.id ?? ip);
  }
}

/** Kiosks and waiter phones, with the link a manager made in the portal. */
@Controller('ordering-device')
@Public()
@UseGuards(ActorThrottlerGuard)
export class OrderingDeviceController {
  constructor(private readonly ordering: OrderingService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  info(@Headers('authorization') auth?: string) {
    return this.ordering.deviceInfo(bearer(auth));
  }

  @Post('sign-in')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  signIn(@Headers('authorization') auth: string | undefined, @Body() dto: WaiterSignInDto) {
    return this.ordering.waiterSignIn(bearer(auth), dto.staffId, dto.pin);
  }

  @Post('orders')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  place(@Headers('authorization') auth: string | undefined, @Body() dto: DevicePlaceDto) {
    return this.ordering.devicePlace(bearer(auth), dto);
  }

  @Get('orders')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  orders(@Headers('authorization') auth?: string) {
    return this.ordering.deviceOrders(bearer(auth));
  }

  @Post('voucher-check')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  voucherCheck(@Headers('authorization') auth: string | undefined, @Body() dto: VoucherCheckDto) {
    return this.ordering.deviceVoucherCheck(bearer(auth), dto);
  }
}

/** Delivery: zones, drivers and the board (Phase 6). */
@Controller()
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get('branches/:branchId/delivery-zones')
  @Dispatch()
  zones(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.delivery.zones(ctx, branchId);
  }

  @Post('branches/:branchId/delivery-zones')
  @Managers(FeatureKey.DELIVERY)
  addZone(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: ZoneDto) {
    return this.delivery.saveZone(ctx, branchId, null, dto);
  }

  @Put('branches/:branchId/delivery-zones/:id')
  @Managers(FeatureKey.DELIVERY)
  saveZone(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Param('id') id: string, @Body() dto: ZoneDto) {
    return this.delivery.saveZone(ctx, branchId, id, dto);
  }

  @Get('drivers')
  @Dispatch()
  drivers(@CurrentTenant() ctx: TenantContext) {
    return this.delivery.drivers(ctx);
  }

  @Post('drivers')
  @Managers(FeatureKey.DELIVERY)
  addDriver(@CurrentTenant() ctx: TenantContext, @Body() dto: DriverDto) {
    return this.delivery.saveDriver(ctx, null, dto);
  }

  @Put('drivers/:id')
  @Managers(FeatureKey.DELIVERY)
  saveDriver(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: DriverDto) {
    return this.delivery.saveDriver(ctx, id, dto);
  }

  @Get('branches/:branchId/delivery-jobs')
  @Dispatch()
  jobs(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('date') date?: string) {
    return this.delivery.jobs(ctx, branchId, date);
  }

  @Post('branches/:branchId/delivery-jobs')
  @Dispatch()
  addJob(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: JobDto) {
    return this.delivery.createJob(ctx, branchId, dto);
  }

  @Post('delivery-jobs/:id/status')
  @HttpCode(200)
  @Dispatch()
  move(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: MoveDto) {
    return this.delivery.move(ctx, id, dto);
  }

  @Get('reports/delivery')
  @Managers(FeatureKey.DELIVERY, StaffRole.ACCOUNTANT)
  report(@CurrentTenant() ctx: TenantContext, @Query('from') from: string, @Query('to') to: string, @Query('branchId') branchId?: string) {
    return this.delivery.report(ctx, from, to, branchId || undefined);
  }
}

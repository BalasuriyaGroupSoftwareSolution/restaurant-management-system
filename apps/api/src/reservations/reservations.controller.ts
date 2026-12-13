import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard } from '../common/throttle/actor-throttler.guard.js';
import { CaptchaGuard } from '../captcha/captcha.guard.js';
import { ReservationsService } from './reservations.service.js';
import type { DepositStatus, ReservationStatus } from './reservations.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class ReservationDto {
  @IsOptional() @Matches(DATE) date?: string;
  @IsOptional() @Matches(TIME) time?: string;
  @IsOptional() @IsInt() @Min(1) @Max(500) partySize?: number;
  @IsOptional() @IsString() @Length(1, 120) guestName?: string;
  @IsOptional() @IsString() @Length(5, 30) guestPhone?: string;
  @IsOptional() @IsInt() @Min(15) @Max(720) durationMinutes?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) tableIds?: string[];
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
  @IsOptional() @IsInt() @Min(0) depositMinor?: number;
  @IsOptional() @IsIn(['NONE', 'PAID', 'REFUNDED', 'KEPT']) depositStatus?: DepositStatus;
}

export class ReservationStatusDto {
  @IsIn(['BOOKED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']) status!: ReservationStatus;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class SettingsDto {
  @IsOptional() @IsBoolean() onlineEnabled?: boolean;
  @IsOptional() @IsIn([15, 30, 60]) slotMinutes?: number;
  @IsOptional() @IsInt() @Min(15) @Max(720) durationMinutes?: number;
  @IsOptional() @Matches(TIME) firstTime?: string;
  @IsOptional() @Matches(TIME) lastTime?: string;
  @IsOptional() @IsInt() @Min(1) @Max(500) maxPartySize?: number;
  @IsOptional() @IsInt() @Min(1) @Max(365) horizonDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10080) minNoticeMinutes?: number;
  @IsOptional() @IsString() @MaxLength(500) guestNote?: string | null;
}

export class WaitlistDto {
  @IsString() @Length(1, 120) guestName!: string;
  @IsOptional() @IsString() @MaxLength(30) guestPhone?: string | null;
  @IsInt() @Min(1) @Max(500) partySize!: number;
  @IsOptional() @IsInt() @Min(0) @Max(600) quotedMinutes?: number | null;
  @IsOptional() @IsString() @MaxLength(200) note?: string | null;
}

export class WaitlistStatusDto {
  @IsIn(['SEATED', 'LEFT']) status!: 'SEATED' | 'LEFT';
}

export class PublicBookingDto {
  @Matches(DATE) date!: string;
  @Matches(TIME) time!: string;
  @IsInt() @Min(1) @Max(500) partySize!: number;
  @IsString() @Length(1, 120) guestName!: string;
  @IsString() @Length(7, 30) guestPhone!: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
  /** Left empty by people; bots fill every field. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  @IsOptional() @IsString() captchaToken?: string;
}

/** Bookings and the waiting list for staff (reservations module). Front-of-house staff with order rights run the day; managers set the rules. */
@Controller()
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get('branches/:branchId/reservations')
  @TenantFeature([FeatureKey.RESERVATIONS], Permission.ORDER_TAKE)
  day(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('date') date: string) {
    return this.reservations.day(ctx, branchId, date);
  }

  @Post('branches/:branchId/reservations')
  @TenantFeature([FeatureKey.RESERVATIONS], Permission.ORDER_TAKE)
  create(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: ReservationDto) {
    return this.reservations.create(ctx, branchId, dto);
  }

  @Patch('reservations/:id')
  @TenantFeature([FeatureKey.RESERVATIONS], Permission.ORDER_TAKE)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReservationDto) {
    return this.reservations.update(ctx, id, dto);
  }

  @Post('reservations/:id/status')
  @TenantFeature([FeatureKey.RESERVATIONS], Permission.ORDER_TAKE)
  status(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReservationStatusDto) {
    return this.reservations.setStatus(ctx, id, dto.status, dto.reason);
  }

  @Get('branches/:branchId/reservation-settings')
  @TenantFeature([FeatureKey.RESERVATIONS], Permission.ORDER_TAKE)
  settings(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.reservations.settings(ctx, branchId);
  }

  @Put('branches/:branchId/reservation-settings')
  @TenantFeature([FeatureKey.RESERVATIONS], Permission.SETTINGS_MANAGE)
  saveSettings(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: SettingsDto) {
    return this.reservations.saveSettings(ctx, branchId, dto);
  }

  @Post('branches/:branchId/waitlist')
  @TenantFeature([FeatureKey.RESERVATIONS], Permission.ORDER_TAKE)
  addWaiting(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: WaitlistDto) {
    return this.reservations.addToWaitlist(ctx, branchId, dto);
  }

  @Post('waitlist/:id/status')
  @TenantFeature([FeatureKey.RESERVATIONS], Permission.ORDER_TAKE)
  closeWaiting(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: WaitlistStatusDto) {
    return this.reservations.closeWaitlist(ctx, id, dto.status);
  }
}

/**
 * The public booking page's API: no sign-in. Rate limited per address, a
 * hidden field catches simple bots, and the captcha (when the server has one
 * set up) guards the booking itself.
 */
@Controller('public/reservations/:slug/:branchCode')
@Public()
@UseGuards(ActorThrottlerGuard)
export class PublicReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  info(@Param('slug') slug: string, @Param('branchCode') branchCode: string) {
    return this.reservations.publicInfo(slug, branchCode);
  }

  @Get('slots')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  slots(@Param('slug') slug: string, @Param('branchCode') branchCode: string, @Query('date') date: string, @Query('party') party: string) {
    return this.reservations.publicSlots(slug, branchCode, date, Number(party));
  }

  @Post()
  @UseGuards(CaptchaGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async book(@Param('slug') slug: string, @Param('branchCode') branchCode: string, @Body() dto: PublicBookingDto) {
    if (dto.website) return { reference: null, accepted: true }; // a bot: say nothing useful
    return this.reservations.publicBook(slug, branchCode, dto);
  }
}

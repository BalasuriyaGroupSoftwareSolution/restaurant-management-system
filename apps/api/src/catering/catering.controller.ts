import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { CATERING_STATUSES, type CateringStatus } from './catering.entities.js';
import { CateringService } from './catering.service.js';

const F = [FeatureKey.CATERING];

export class CateringLineDto {
  @IsString() @MaxLength(200) description!: string;
  @IsNumber() @Min(0.001) @Max(100000) quantity!: number;
  @IsInt() @Min(0) unitPriceMinor!: number;
  @IsOptional() @IsString() @MaxLength(40) productId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) packageId?: string | null;
}
export class PackageItemDto {
  @IsOptional() @IsString() @MaxLength(40) productId!: string | null;
  @IsString() @MaxLength(200) description!: string;
  @IsNumber() @Min(0.001) @Max(100) quantity!: number;
}
export class PackageDto {
  @IsString() @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string | null;
  @IsInt() @Min(0) pricePerGuestMinor!: number;
  @IsInt() @Min(1) @Max(10000) minGuests!: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => PackageItemDto) items!: PackageItemDto[];
  @IsOptional() @IsBoolean() active?: boolean;
}
export class CateringDto {
  @IsString() @MaxLength(120) customerName!: string;
  @IsString() @MaxLength(30) customerPhone!: string;
  @IsOptional() @IsString() @MaxLength(254) customerEmail?: string | null;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) eventDate!: string;
  @IsOptional() @Matches(/^\d{2}:\d{2}$/) eventTime?: string | null;
  @IsInt() @Min(1) @Max(10000) guests!: number;
  @IsOptional() @IsString() @MaxLength(400) venue?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => CateringLineDto) lines!: CateringLineDto[];
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
}
export class StatusDto {
  @IsIn(CATERING_STATUSES) status!: CateringStatus;
  @IsOptional() @IsString() @MaxLength(300) reason?: string | null;
}
export class PayDto {
  @IsInt() @Min(1) amountMinor!: number;
  @IsIn(['CASH', 'CARD', 'BANK']) method!: 'CASH' | 'CARD' | 'BANK';
  @IsOptional() @IsString() @MaxLength(60) reference?: string | null;
}

/** Catering quotes and event orders, for staff who take orders; payments need payment rights. */
@Controller()
export class CateringController {
  constructor(private readonly catering: CateringService) {}

  @Get('branches/:branchId/catering')
  @TenantFeature(F, Permission.ORDER_TAKE)
  list(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.catering.list(ctx, branchId, from, to);
  }

  @Post('branches/:branchId/catering')
  @TenantFeature(F, Permission.ORDER_TAKE)
  create(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: CateringDto) {
    return this.catering.create(ctx, branchId, dto);
  }

  @Put('catering/:id')
  @TenantFeature(F, Permission.ORDER_TAKE)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: CateringDto) {
    return this.catering.update(ctx, id, dto);
  }

  @Post('catering/:id/status')
  @HttpCode(200)
  @TenantFeature(F, Permission.ORDER_TAKE)
  move(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: StatusDto) {
    return this.catering.move(ctx, id, dto.status, dto.reason);
  }

  @Get('catering-packages')
  @TenantFeature(F, Permission.ORDER_TAKE)
  packages(@CurrentTenant() ctx: TenantContext) {
    return this.catering.packages(ctx);
  }

  @Post('catering-packages')
  @TenantFeature(F, Permission.PROMOTION_MANAGE)
  createPackage(@CurrentTenant() ctx: TenantContext, @Body() dto: PackageDto) {
    return this.catering.savePackage(ctx, null, dto);
  }

  @Put('catering-packages/:id')
  @TenantFeature(F, Permission.PROMOTION_MANAGE)
  updatePackage(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: PackageDto) {
    return this.catering.savePackage(ctx, id, dto);
  }

  @Get('catering/:id/costing')
  @TenantFeature(F, Permission.REPORTS_VIEW)
  costing(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.catering.costing(ctx, id);
  }

  @Post('catering/:id/payments')
  @HttpCode(200)
  @TenantFeature(F, Permission.PAYMENT_TAKE)
  pay(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: PayDto) {
    return this.catering.pay(ctx, id, dto.amountMinor, dto.method, dto.reference);
  }
}

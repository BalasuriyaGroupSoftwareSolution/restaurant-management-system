import { applyDecorators, Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { FeatureKey, SETUP_ROLES } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { TenantScoped } from '../tenancy/context/tenant-scoped.decorator.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { FranchiseService } from './franchise.service.js';
import { FranchiseMenuService } from './franchise-menu.service.js';

/** The franchisor's owner or admin, with the franchise module. */
const Franchisor = () => applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...SETUP_ROLES]), SetMetadata(REQUIRED_FEATURES_KEY, [FeatureKey.FRANCHISE]), UseGuards(TenantContextGuard, FeatureGuard));

export class AgreementDto {
  @IsString() @MaxLength(120) franchiseeName!: string;
  @IsInt() @Min(0) @Max(5000) royaltyBp!: number;
  @IsOptional() @IsInt() @Min(0) @Max(5000) marketingBp?: number;
  @IsOptional() @IsInt() @Min(0) monthlyFeeMinor?: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) startsOn!: string;
}
export class JoinDto {
  @IsString() @MaxLength(20) code!: string;
}
export class PublishMenuDto {
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}
export class ApplyMenuDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsBoolean() keepMyPrices?: boolean;
  @IsOptional() @IsBoolean() removeDropped?: boolean;
}
export class PeriodDto {
  @Matches(/^\d{4}-\d{2}$/) period!: string;
}

@Controller('franchise')
export class FranchiseController {
  constructor(
    private readonly franchise: FranchiseService,
    private readonly menus: FranchiseMenuService,
  ) {}

  /** The head office sends its menu as it is now, as a new version. */
  @Post('menu/releases')
  @Franchisor()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  publishMenu(@CurrentTenant() ctx: TenantContext, @Body() dto: PublishMenuDto) {
    return this.menus.publish(ctx, dto.note);
  }

  @Get('menu/releases')
  @Franchisor()
  menuReleases(@CurrentTenant() ctx: TenantContext) {
    return this.menus.releases(ctx);
  }

  /** The franchisee's side: the newest head-office menu, and taking it in. */
  @Get('menu/incoming')
  @TenantScoped(...SETUP_ROLES)
  incomingMenu(@CurrentTenant() ctx: TenantContext) {
    return this.menus.incoming(ctx);
  }

  @Post('menu/apply')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @TenantScoped(...SETUP_ROLES)
  applyMenu(@CurrentTenant() ctx: TenantContext, @Body() dto: ApplyMenuDto) {
    return this.menus.apply(ctx, dto);
  }

  @Get('agreements')
  @Franchisor()
  agreements(@CurrentTenant() ctx: TenantContext) {
    return this.franchise.agreements(ctx);
  }

  @Post('agreements')
  @Franchisor()
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: AgreementDto) {
    return this.franchise.create(ctx, dto);
  }

  @Put('agreements/:id')
  @Franchisor()
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AgreementDto) {
    return this.franchise.update(ctx, id, dto);
  }

  @Post('agreements/:id/new-code')
  @Franchisor()
  newCode(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.franchise.newInvite(ctx, id);
  }

  @Post('agreements/:id/end')
  @HttpCode(200)
  @Franchisor()
  end(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.franchise.end(ctx, id);
  }

  @Get('statements')
  @Franchisor()
  statements(@CurrentTenant() ctx: TenantContext, @Query('period') period: string) {
    return this.franchise.statements(ctx, period);
  }

  @Get('statements.csv')
  @Franchisor()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="royalties.csv"')
  statementsCsv(@CurrentTenant() ctx: TenantContext, @Query('period') period: string) {
    return this.franchise.statementsCsv(ctx, period);
  }

  @Post('statements')
  @HttpCode(200)
  @Franchisor()
  generate(@CurrentTenant() ctx: TenantContext, @Body() dto: PeriodDto) {
    return this.franchise.generate(ctx, dto.period);
  }

  @Post('statements/:id/issue')
  @HttpCode(200)
  @Franchisor()
  issue(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.franchise.issue(ctx, id);
  }

  /** The franchisee's side: no module needed, owner or admin only. */
  @Post('join')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @TenantScoped(...SETUP_ROLES)
  join(@CurrentTenant() ctx: TenantContext, @Body() dto: JoinDto) {
    return this.franchise.join(ctx, dto.code);
  }

  @Get('mine')
  @TenantScoped(...SETUP_ROLES)
  mine(@CurrentTenant() ctx: TenantContext) {
    return this.franchise.mine(ctx);
  }
}

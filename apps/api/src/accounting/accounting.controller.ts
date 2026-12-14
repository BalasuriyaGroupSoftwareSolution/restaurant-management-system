import { applyDecorators, Body, Controller, Get, Header, Put, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsString, MaxLength, ValidateNested } from 'class-validator';
import { FeatureKey, SETUP_ROLES, StaffRole } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { AccountingService } from './accounting.service.js';

/** The owner, an admin or the accountant, with the accounting module. */
const Accounts = () =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...SETUP_ROLES, StaffRole.ACCOUNTANT]), SetMetadata(REQUIRED_FEATURES_KEY, [FeatureKey.ACCOUNTING_INTEGRATION]), UseGuards(TenantContextGuard, FeatureGuard));

export class AccountRowDto {
  @IsString() @MaxLength(40) key!: string;
  @IsString() @MaxLength(30) code!: string;
  @IsString() @MaxLength(80) name!: string;
}
export class AccountsDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AccountRowDto) accounts!: AccountRowDto[];
}

@Controller('accounting')
export class AccountingController {
  constructor(private readonly accounting: AccountingService) {}

  @Get('accounts')
  @Accounts()
  accounts(@CurrentTenant() ctx: TenantContext) {
    return this.accounting.accounts(ctx);
  }

  @Put('accounts')
  @Accounts()
  save(@CurrentTenant() ctx: TenantContext, @Body() dto: AccountsDto) {
    return this.accounting.saveAccounts(ctx, dto.accounts);
  }

  @Get('journal')
  @Accounts()
  journal(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.accounting.journal(ctx, from, to, branchId || undefined);
  }

  @Get('journal.csv')
  @Accounts()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="dineflow-journal.csv"')
  journalCsv(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.accounting.journalCsv(ctx, from, to, branchId || undefined);
  }
}

import { Controller, Get, Query } from '@nestjs/common';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { VoucherReportsService } from './voucher-reports.service.js';

/** Voucher and corporate figures for owners and accountants (voucher.reports). */
@Controller('voucher-reports')
export class VoucherReportsController {
  constructor(private readonly reports: VoucherReportsService) {}

  @Get()
  @TenantFeature([FeatureKey.VOUCHER_BASIC], Permission.VOUCHER_REPORTS)
  report(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.reports.report(ctx, { from, to, branchId });
  }
}

import { Controller, Get } from '@nestjs/common';
import { StaffRole } from '@dineflow/shared-types';
import { AllowWhenSuspended, TenantScoped } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { BillingService } from './billing.service.js';

/**
 * The restaurant's view of its own DineFlow subscription. These routes keep
 * working while the restaurant is suspended, so the owner can see why and how to pay.
 */
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  /** Plan, dates, usage, payment history and how to pay. Owner and admin only. */
  @Get()
  @TenantScoped(StaffRole.OWNER, StaffRole.ADMIN)
  @AllowWhenSuspended()
  full(@CurrentTenant() ctx: TenantContext) {
    return this.billing.forTenant(ctx.tenantId, true);
  }

  /** Status and dates only, for the warning banner every staff member sees. */
  @Get('status')
  @TenantScoped()
  @AllowWhenSuspended()
  status(@CurrentTenant() ctx: TenantContext) {
    return this.billing.forTenant(ctx.tenantId, false);
  }
}

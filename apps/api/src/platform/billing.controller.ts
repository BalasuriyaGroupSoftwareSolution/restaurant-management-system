import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { StaffRole } from '@dineflow/shared-types';
import { AllowWhenSuspended, TenantScoped } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { BillingService } from './billing.service.js';
import { PayHereService } from './payhere.service.js';
import { PayHereCheckoutDto } from './payhere.dto.js';
import { Public } from '../auth/decorators/public.decorator.js';

/**
 * The restaurant's view of its own DineFlow subscription. These routes keep
 * working while the restaurant is suspended, so the owner can see why and how to pay.
 */
@Controller('billing')
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly payhere: PayHereService,
  ) {}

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

  /** Builds a server-signed hosted recurring checkout for an open subscription invoice. */
  @Post('payhere/checkout')
  @TenantScoped(StaffRole.OWNER, StaffRole.ADMIN)
  @AllowWhenSuspended()
  checkout(@CurrentTenant() ctx: TenantContext, @Body() dto: PayHereCheckoutDto) {
    return this.payhere.checkout(ctx.tenantId, ctx.userId, dto);
  }

  /** PayHere sends a form-encoded server callback; signatures are verified before any billing changes. */
  @Public()
  @Post('payhere/notify')
  @HttpCode(200)
  notify(@Body() body: Record<string, unknown>) {
    return this.payhere.notify(body);
  }
}

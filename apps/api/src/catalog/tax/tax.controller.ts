import { Controller, Get } from '@nestjs/common';
import { TenantScoped } from '../../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import { TaxPackService } from './tax-pack.service.js';

@Controller('tax')
export class TaxController {
  constructor(private readonly packs: TaxPackService) {}

  /** The tenant's country pack: categories, rates with their sources, and units. For the menu screens. */
  @Get('pack')
  @TenantScoped()
  pack(@CurrentTenant() ctx: TenantContext) {
    return this.packs.packForTenant(ctx.tenantId);
  }
}

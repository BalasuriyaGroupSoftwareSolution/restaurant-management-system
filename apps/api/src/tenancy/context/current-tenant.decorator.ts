import { createParamDecorator, InternalServerErrorException, type ExecutionContext } from '@nestjs/common';
import type { RequestWithTenant, TenantContext } from './tenant-context.js';

/** Injects the TenantContext set by TenantContextGuard. */
export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const req = ctx.switchToHttp().getRequest<RequestWithTenant>();
    if (!req.tenantContext) {
      // A route used @CurrentTenant() without @TenantScoped(): a programming error.
      throw new InternalServerErrorException('Tenant context missing');
    }
    return req.tenantContext;
  },
);

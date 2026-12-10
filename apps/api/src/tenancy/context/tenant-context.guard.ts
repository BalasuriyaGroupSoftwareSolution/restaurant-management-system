import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StaffRole, TENANT_HEADER, TenantStatus } from '@dineflow/shared-types';
import { StaffMemberEntity } from '../entities/staff-member.entity.js';
import { TenantEntity } from '../entities/tenant.entity.js';
import type { TokenPayload } from '../../auth/interfaces/token-payload.interface.js';
import { ALLOW_SUSPENDED_KEY, TENANT_ROLES_KEY, type RequestWithTenant } from './tenant-context.js';


/**
 * Runs after the global JWT guard. Turns "logged-in user + tenant header" into
 * a TenantContext, or refuses the request.
 */
@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(StaffMemberEntity)
    private readonly staffRepo: Repository<StaffMemberEntity>,
    @InjectRepository(TenantEntity)
    private readonly tenantRepo: Repository<TenantEntity>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithTenant>();
    const user = req.user as TokenPayload | undefined;
    if (!user?.id) {
      throw new UnauthorizedException();
    }

    const header = req.headers[TENANT_HEADER];
    const tenantId = Array.isArray(header) ? header[0] : header;
    if (!tenantId) {
      throw new BadRequestException(`Missing ${TENANT_HEADER} header`);
    }

    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    const member = tenant
      ? await this.staffRepo.findOne({ where: { tenantId, userId: user.id, active: true } })
      : null;

    // Same answer for "no such tenant" and "not a member", so tenant ids cannot be probed.
    if (!tenant || !member) {
      throw new ForbiddenException('You are not a member of this tenant');
    }
    const allowSuspended = this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_SUSPENDED_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (tenant.status !== TenantStatus.ACTIVE && !allowSuspended) {
      throw new ForbiddenException(
        'This restaurant is suspended. The owner can see why, and how to pay, on the Billing page.',
      );
    }

    const roles =
      this.reflector.getAllAndOverride<StaffRole[] | undefined>(TENANT_ROLES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    if (roles.length > 0 && !roles.includes(member.role)) {
      throw new ForbiddenException('Your role does not allow this action');
    }

    req.tenantContext = {
      tenantId,
      userId: user.id,
      staffMemberId: member.id,
      role: member.role,
      branchId: member.branchId,
    };
    return true;
  }
}

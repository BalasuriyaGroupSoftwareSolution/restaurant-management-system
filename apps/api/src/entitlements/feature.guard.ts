import { applyDecorators, ForbiddenException, Injectable, InternalServerErrorException, SetMetadata, UseGuards, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Permission } from '@dineflow/shared-types';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { PermissionGuard, permissionsOf, REQUIRED_PERMISSIONS_KEY } from '../tenancy/context/permission.guard.js';
import { RolePermissionsEntity } from '../tenancy/entities/role-permissions.entity.js';
import { TENANT_ROLES_KEY, type RequestWithTenant } from '../tenancy/context/tenant-context.js';
import { EntitlementsService } from './entitlements.service.js';

/** Metadata key: the features a route needs (all of them). */
export const REQUIRED_FEATURES_KEY = 'dineflow:requiredFeatures';

/** Runs after TenantContextGuard. Refuses with 403 FEATURE_NOT_ENABLED unless every feature is on. */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlements: EntitlementsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const needed = this.reflector.getAllAndOverride<string[] | undefined>(REQUIRED_FEATURES_KEY, [context.getHandler(), context.getClass()]) ?? [];
    if (needed.length === 0) return true;
    const ctx = context.switchToHttp().getRequest<RequestWithTenant>().tenantContext;
    if (!ctx) throw new InternalServerErrorException('Tenant context missing');
    for (const key of needed) await this.entitlements.assert(ctx.tenantId, key);
    return true;
  }
}

/** Only the feature check; use with a route that is already tenant-scoped through @TenantFeature. */
export function RequiresFeature(...features: string[]) {
  return SetMetadata(REQUIRED_FEATURES_KEY, features);
}

/**
 * A restaurant route that needs paid features and staff permissions:
 * tenant context, then the role's permissions, then the features. The
 * feature list can also be set separately with @RequiresFeature on a route.
 *
 *   @TenantFeature([FeatureKey.VOUCHER_BULK_GENERATION], Permission.VOUCHER_BULK_GENERATE)
 */
export function TenantFeature(features: string[], ...permissions: Permission[]) {
  return applyDecorators(
    SetMetadata(TENANT_ROLES_KEY, []),
    SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions),
    ...(features.length ? [SetMetadata(REQUIRED_FEATURES_KEY, features)] : []),
    UseGuards(TenantContextGuard, PermissionGuard, FeatureGuard),
  );
}

/** Metadata key: the route needs at least one of these permissions. */
export const ANY_PERMISSION_KEY = 'dineflow:anyPermission';

/** Refuses with 403 unless the role has at least one of the listed permissions. */
@Injectable()
export class AnyPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(RolePermissionsEntity) private readonly repo: Repository<RolePermissionsEntity>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const any = this.reflector.getAllAndOverride<Permission[] | undefined>(ANY_PERMISSION_KEY, [context.getHandler(), context.getClass()]) ?? [];
    if (any.length === 0) return true;
    const ctx = context.switchToHttp().getRequest<RequestWithTenant>().tenantContext;
    if (!ctx) throw new InternalServerErrorException('Tenant context missing');
    const has = await permissionsOf(this.repo, ctx.tenantId, ctx.role);
    if (!any.some((p) => has.includes(p))) throw new ForbiddenException('Your role does not allow this action');
    return true;
  }
}

/**
 * Like @TenantFeature, but one of the permissions is enough. For pages two
 * kinds of staff read, e.g. an agreement read by managers (corporate.manage)
 * and by accountants (corporate.settle).
 */
export function TenantFeatureAny(features: string[], ...anyOf: Permission[]) {
  return applyDecorators(
    SetMetadata(TENANT_ROLES_KEY, []),
    SetMetadata(ANY_PERMISSION_KEY, anyOf),
    ...(features.length ? [SetMetadata(REQUIRED_FEATURES_KEY, features)] : []),
    UseGuards(TenantContextGuard, AnyPermissionGuard, FeatureGuard),
  );
}

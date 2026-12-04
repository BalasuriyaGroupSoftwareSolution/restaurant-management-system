import type { StaffRole } from '@dineflow/shared-types';
import type { Request } from 'express';

/** Who is acting, for which tenant, with which role. Set by TenantContextGuard. */
export interface TenantContext {
  tenantId: string;
  userId: string;
  staffMemberId: string;
  role: StaffRole;
  /** null when the staff member works across all branches. */
  branchId: string | null;
}

export type RequestWithTenant = Request & { tenantContext?: TenantContext };

/** Metadata key for the roles a @TenantScoped() route allows. */
export const TENANT_ROLES_KEY = 'dineflow:tenantRoles';

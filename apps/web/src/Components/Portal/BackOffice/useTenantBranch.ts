import { useWorkspace } from '../Workspace/workspace-context';

/**
 * The restaurant and branch chosen in the top bar (see WorkspaceProvider).
 * Kept with the same shape as before, so pages did not have to change how
 * they read it; changing them here changes them for the whole website.
 */
export function useTenantBranch() {
  const { memberships, tenantId, setTenantId, branches, branchId, setBranchId, currency } = useWorkspace();
  return { memberships, tenantId, setTenantId, branches, branchId, setBranchId, currency };
}

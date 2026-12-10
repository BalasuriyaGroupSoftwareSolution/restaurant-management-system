import { createContext, useContext } from 'react';
import type { Branch, Membership } from '../Menu/menu.types';

/**
 * The restaurant and branch picked in the top bar. Every back-office page
 * reads them from here, so you choose them once for the whole website.
 */
export interface Workspace {
  memberships: Membership[];
  tenantId: string | null;
  setTenantId: (id: string) => void;
  branches: Branch[];
  branchId: string;
  setBranchId: (id: string) => void;
  /** The chosen restaurant's currency, e.g. "LKR". */
  currency: string;
  /** Your role in the chosen restaurant, e.g. "OWNER". */
  role: string | null;
  loading: boolean;
  error: string | null;
  /** Load the restaurants and branches again (after adding one). */
  reload: () => void;
}

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace(): Workspace {
  const ws = useContext(WorkspaceContext);
  if (!ws) throw new Error('useWorkspace must be used inside <WorkspaceProvider>');
  return ws;
}

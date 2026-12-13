import { useEffect, useState } from 'react';
import { ALL_PERMISSIONS } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { useWorkspace } from '../Workspace/workspace-context';

export interface RolePermissions {
  role: string;
  permissions: string[];
  maxDiscountPercent: number;
  version: number;
}

/**
 * What your role may do in the chosen restaurant, for showing or hiding
 * buttons. The API still makes the real check on every call. Null while loading.
 */
export function useMyPermissions(): Set<string> | null {
  const { tenantId, role } = useWorkspace();
  const [list, setList] = useState<{ key: string; perms: Set<string> } | null>(null);
  const key = `${tenantId}:${role}`;
  useEffect(() => {
    if (!tenantId || !role) return;
    let live = true;
    dfApi<RolePermissions[]>('get', '/role-permissions', tenantId)
      .then((rows) => {
        if (!live) return;
        const mine = role === 'OWNER' ? [...ALL_PERMISSIONS] : (rows.find((r) => r.role === role)?.permissions ?? []);
        setList({ key: `${tenantId}:${role}`, perms: new Set(mine) });
      })
      .catch(() => live && setList({ key: `${tenantId}:${role}`, perms: new Set() }));
    return () => {
      live = false;
    };
  }, [tenantId, role]);
  return list && list.key === key ? list.perms : null;
}

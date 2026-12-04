import { useEffect, useState } from 'react';
import { dfApi } from '../../../API/dineflowApi';
import type { Branch, Membership } from '../Menu/menu.types';

const TENANT_KEY = 'dineflow.tenantId';

/** The restaurant and branch pickers shared by the back-office screens. */
export function useTenantBranch(onError: (e: unknown) => void) {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(() => localStorage.getItem(TENANT_KEY));
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState('');

  useEffect(() => {
    dfApi<Membership[]>('get', '/tenants/mine')
      .then((mine) => {
        setMemberships(mine);
        setTenantId((current) => (current && mine.some((m) => m.tenant.id === current) ? current : (mine[0]?.tenant.id ?? null)));
      })
      .catch(onError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    localStorage.setItem(TENANT_KEY, tenantId);
    dfApi<Branch[]>('get', '/branches', tenantId)
      .then((b) => {
        setBranches(b);
        setBranchId((current) => (current && b.some((x) => x.id === current) ? current : (b[0]?.id ?? '')));
      })
      .catch(onError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  const currency = memberships.find((m) => m.tenant.id === tenantId)?.tenant.currencyCode ?? '';
  return { memberships, tenantId, setTenantId, branches, branchId, setBranchId, currency };
}

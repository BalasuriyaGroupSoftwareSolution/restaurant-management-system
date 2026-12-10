import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dfApi } from '../../../API/dineflowApi';
import type { Branch, Membership } from '../Menu/menu.types';
import { WorkspaceContext, type Workspace } from './workspace-context';

const TENANT_KEY = 'dineflow.tenantId';
const BRANCH_KEY = 'dineflow.branchId';
const errorText = (e: unknown) => String(e instanceof Error ? e.message : e);

/** Loads the restaurants you work for and their branches, and remembers your choice on this computer. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [tenantId, setTenant] = useState<string | null>(() => localStorage.getItem(TENANT_KEY));
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranch] = useState<string>(() => localStorage.getItem(BRANCH_KEY) ?? '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    dfApi<Membership[]>('get', '/tenants/mine')
      .then((mine) => {
        if (!live) return;
        setMemberships(mine);
        setTenant((current) => (current && mine.some((m) => m.tenant.id === current) ? current : (mine[0]?.tenant.id ?? null)));
        if (mine.length === 0) setLoading(false);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setError(errorText(e));
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [tick]);

  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    localStorage.setItem(TENANT_KEY, tenantId);
    dfApi<Branch[]>('get', '/branches', tenantId)
      .then((b) => {
        if (!live) return;
        setBranches(b);
        setBranch((current) => (current && b.some((x) => x.id === current) ? current : (b[0]?.id ?? '')));
        setError(null);
      })
      .catch((e: unknown) => live && setError(errorText(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [tenantId, tick]);

  useEffect(() => {
    if (branchId) localStorage.setItem(BRANCH_KEY, branchId);
  }, [branchId]);

  const setTenantId = useCallback((id: string) => {
    setBranches([]);
    setBranch('');
    setTenant(id);
  }, []);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  const value = useMemo<Workspace>(() => {
    const m = memberships.find((x) => x.tenant.id === tenantId);
    return {
      memberships,
      tenantId,
      setTenantId,
      branches,
      branchId,
      setBranchId: setBranch,
      currency: m?.tenant.currencyCode ?? '',
      role: m?.role ?? null,
      loading,
      error,
      reload,
    };
  }, [memberships, tenantId, setTenantId, branches, branchId, loading, error, reload]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

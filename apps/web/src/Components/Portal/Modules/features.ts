import { useEffect, useState } from 'react';
import { dfApi } from '../../../API/dineflowApi';
import { useWorkspace } from '../Workspace/workspace-context';

/**
 * Which modules (feature keys) the chosen restaurant has: its plan plus any
 * add-on, trial or grant. Asked once per restaurant and kept for a minute;
 * call forgetFeatures() after a change (an approved request, a cancel).
 *
 * The website only hides or explains screens; the API makes the real check.
 */
const cache = new Map<string, { at: number; keys: Promise<Set<string>> }>();
const TTL = 60_000;

function load(tenantId: string): Promise<Set<string>> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL) return hit.keys;
  const keys = dfApi<{ features: string[] }>('get', '/billing/entitlements', tenantId)
    .then((r) => new Set(r.features))
    .catch(() => {
      cache.delete(tenantId);
      return new Set<string>();
    });
  cache.set(tenantId, { at: Date.now(), keys });
  return keys;
}

export function forgetFeatures(): void {
  cache.clear();
}

/** The restaurant's modules, or null while loading. */
export function useFeatures(): Set<string> | null {
  const { tenantId } = useWorkspace();
  const [state, setState] = useState<{ tenantId: string; keys: Set<string> } | null>(null);
  useEffect(() => {
    if (!tenantId) return;
    let live = true;
    void load(tenantId).then((keys) => live && setState({ tenantId, keys }));
    return () => {
      live = false;
    };
  }, [tenantId]);
  return state && state.tenantId === tenantId ? state.keys : null;
}

/** true / false, or null while loading. */
export function useHasFeature(key: string): boolean | null {
  const keys = useFeatures();
  return keys ? keys.has(key) : null;
}

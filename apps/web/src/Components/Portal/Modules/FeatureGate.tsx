import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { PORTAL_ROUTES } from '../Routes/definitions/portal-routes.def';
import { useHasFeature } from './features';

/**
 * Shows its children only when the restaurant has the module. Otherwise it
 * shows a short note with a link to Modules & Add-ons (or the fallback given).
 * Nothing is shown while the answer is loading.
 */
export function FeatureGate({ feature, name, children, fallback }: { feature: string; name: string; children: ReactNode; fallback?: ReactNode }) {
  const has = useHasFeature(feature);
  if (has === null) return null;
  if (has) return <>{children}</>;
  if (fallback !== undefined) return <>{fallback}</>;
  return (
    <div className="ui-panel feature-locked" role="note">
      <div className="ui-panel-body">
        <Lock size={16} /> <strong>{name}</strong> is not part of your plan.{' '}
        <Link to={`/${PORTAL_ROUTES.MODULES}`}>See Modules &amp; Add-ons</Link> to ask for it or try it free.
      </div>
    </div>
  );
}

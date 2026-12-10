import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { TenantBilling } from '@dineflow/shared-types';
import { dfApi } from '../../../API/dineflowApi';
import { day } from '../Platform/platform';

const TENANT_KEY = 'dineflow.tenantId';
const DAY_MS = 86_400_000;

/**
 * A strip at the top of every back-office page when the subscription needs
 * attention: trial ending within 7 days, payment overdue, or suspended.
 */
export function SubscriptionBanner() {
  const { pathname } = useLocation();
  const [b, setB] = useState<TenantBilling | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const tenantId = localStorage.getItem(TENANT_KEY);
    if (!tenantId || pathname.startsWith('/platform')) return;
    let live = true;
    dfApi<TenantBilling>('get', '/billing/status', tenantId)
      .then((r) => {
        if (!live) return;
        setB(r);
        setNow(Date.now());
      })
      .catch(() => live && setB(null));
    return () => {
      live = false;
    };
  }, [pathname]);

  if (!b?.status || pathname.startsWith('/platform')) return null;
  const link = (
    <Link to="/billing" className="subscription-banner-link">
      See billing
    </Link>
  );
  if (b.status === 'SUSPENDED' || b.status === 'CANCELLED') {
    return (
      <div className="alert alert-error subscription-banner" role="alert">
        {b.tenantName} is {b.status === 'SUSPENDED' ? 'suspended' : 'cancelled'}. Tills keep selling offline but do not upload. {link}
      </div>
    );
  }
  if (b.status === 'PAST_DUE') {
    return (
      <div className="alert alert-error subscription-banner" role="alert">
        Payment for {b.tenantName} is overdue. Everything keeps working until {day(b.graceEndsAt)}. {link}
      </div>
    );
  }
  if (b.status === 'TRIAL' && b.trialEndsAt && new Date(b.trialEndsAt).getTime() - now < 7 * DAY_MS) {
    return (
      <div className="alert alert-info subscription-banner" role="status">
        The free trial for {b.tenantName} ends on {day(b.trialEndsAt)}. {link}
      </div>
    );
  }
  return null;
}

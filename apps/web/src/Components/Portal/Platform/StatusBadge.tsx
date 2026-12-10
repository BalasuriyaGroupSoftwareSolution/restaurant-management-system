import type { SubscriptionStatus } from '@dineflow/shared-types';
import { STATUS_LABEL } from './platform';

const STATUS_BADGE: Record<SubscriptionStatus, string> = {
  TRIAL: 'badge-info',
  ACTIVE: 'badge-success',
  PAST_DUE: 'badge-warning',
  SUSPENDED: 'badge-danger',
  CANCELLED: 'badge-danger',
};

export function StatusBadge({ status }: { status: SubscriptionStatus | null }) {
  if (!status) return <span className="badge">No plan</span>;
  return <span className={`badge ${STATUS_BADGE[status]}`}>{STATUS_LABEL[status]}</span>;
}


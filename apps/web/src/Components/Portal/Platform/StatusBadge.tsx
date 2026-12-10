import type { SubscriptionStatus } from '@dineflow/shared-types';
import { STATUS_LABEL } from './platform';
import { Badge, type Tone } from '../UI/ui';

const STATUS_TONE: Record<SubscriptionStatus, Tone> = {
  TRIAL: 'info',
  ACTIVE: 'success',
  PAST_DUE: 'warning',
  SUSPENDED: 'danger',
  CANCELLED: 'neutral',
};

export function StatusBadge({ status }: { status: SubscriptionStatus | null }) {
  if (!status) return <Badge>No plan</Badge>;
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

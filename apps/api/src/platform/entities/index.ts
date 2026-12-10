import { PlatformAdminEntity } from './platform-admin.entity.js';
import { PlanEntity } from './plan.entity.js';
import { SubscriptionEntity } from './subscription.entity.js';
import { SubscriptionEventEntity } from './subscription-event.entity.js';
import { SubscriptionPaymentEntity } from './subscription-payment.entity.js';
import { SubscriptionInvoiceEntity } from './subscription-invoice.entity.js';
import { PosReleaseEntity } from './pos-release.entity.js';
import { DatabaseBackupEntity } from './database-backup.entity.js';

export {
  PlatformAdminEntity,
  PlanEntity,
  SubscriptionEntity,
  SubscriptionEventEntity,
  SubscriptionPaymentEntity,
  SubscriptionInvoiceEntity,
  PosReleaseEntity,
  DatabaseBackupEntity,
};

export const PLATFORM_ENTITIES = [
  PlatformAdminEntity,
  PlanEntity,
  SubscriptionEntity,
  SubscriptionEventEntity,
  SubscriptionPaymentEntity,
  SubscriptionInvoiceEntity,
  PosReleaseEntity,
  DatabaseBackupEntity,
];

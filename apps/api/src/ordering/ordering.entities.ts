import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { moneyTransformer } from '../catalog/entities/money.transformer.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/** A branch's online store: open or closed, pickup and delivery, smallest order. */
@Entity('ordering_settings')
@Index('UQ_ORDERING_SETTINGS_BRANCH', ['tenantId', 'branchId'], { unique: true })
export class OrderingSettingsEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'boolean', default: false })
  onlineEnabled!: boolean;

  @Column({ type: 'boolean', default: true })
  pickupEnabled!: boolean;

  @Column({ type: 'boolean', default: false })
  deliveryEnabled!: boolean;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  minOrderMinor!: number;

  /** Minutes the kitchen usually needs, shown to customers. */
  @Column({ type: 'int', default: 20 })
  prepMinutes!: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  customerNote!: string | null;

  /** Customers may order for later today or a coming day. */
  @Column({ type: 'boolean', default: false })
  scheduledEnabled!: boolean;

  @Column({ type: 'int', default: 7 })
  maxDaysAhead!: number;
}

/** A kiosk or a waiter phone paired to a branch with a one-time link. */
@Entity('ordering_device')
@Index('UQ_ORDERING_DEVICE_TOKEN', ['tokenHash'], { unique: true })
@Index('IDX_ORDERING_DEVICE_BRANCH', ['tenantId', 'branchId'])
@Check('CHK_ORDERING_DEVICE_KIND', `"kind" IN ('KIOSK', 'WAITER')`)
export class OrderingDeviceEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 8 })
  kind!: 'KIOSK' | 'WAITER';

  @Column({ type: 'varchar', length: 40 })
  name!: string;

  @Column({ type: 'varchar', length: 64 })
  tokenHash!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  createdBy!: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt!: Date | null;

  /** Wrong waiter PINs in a row on this device; five lock it for 15 minutes. */
  @Column({ type: 'int', default: 0 })
  failedPins!: number;

  @Column({ type: 'timestamptz', nullable: true })
  lockedUntil!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;
}

export type IncomingSource = 'ONLINE' | 'KIOSK' | 'WAITER';
export type IncomingStatus = 'NEW' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';

/** One line as the customer or waiter chose it, priced from the branch menu. */
export interface IncomingLine {
  productId: string;
  variantId: string | null;
  modifierIds: string[];
  quantity: number;
  note: string | null;
  name: string;
  variantName: string | null;
  modifiers: string[];
  unitPriceMinor: number;
  totalMinor: number;
}

/**
 * An order placed online, on a kiosk or by a waiter, waiting for a till to
 * take it. The till makes the real order (receipt, kitchen, payment); this
 * row keeps the link so the customer can follow it.
 */
@Entity('incoming_order')
@Index('IDX_INCOMING_BRANCH_STATUS', ['tenantId', 'branchId', 'status', 'placedAt'])
@Index('IDX_INCOMING_CUSTOMER', ['tenantId', 'customerId'])
@Index('UQ_INCOMING_NUMBER', ['tenantId', 'branchId', 'number'], { unique: true })
@Index('UQ_INCOMING_TRACKING', ['trackingHash'], { unique: true, where: '"trackingHash" IS NOT NULL' })
@Index('UQ_INCOMING_DEVICE_CLIENT_REF', ['deviceId', 'clientRef'], { unique: true, where: '"clientRef" IS NOT NULL' })
@Check('CHK_INCOMING_SOURCE', `"source" IN ('ONLINE', 'KIOSK', 'WAITER')`)
@Check('CHK_INCOMING_STATUS', `"status" IN ('NEW', 'ACCEPTED', 'REJECTED', 'CANCELLED')`)
@Check('CHK_INCOMING_CHANNEL', `"channel" IN ('DINE_IN', 'TAKEAWAY', 'DELIVERY')`)
export class IncomingOrderEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 8 })
  source!: IncomingSource;

  /** Running number per branch, shown to the customer (O-17, K-4, W-9). */
  @Column({ type: 'int' })
  number!: number;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  deviceId!: string | null;

  /** The kiosk or waiter phone's own id for the order, so one sent again after being offline is not taken twice. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  clientRef!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  staffMemberId!: string | null;

  @Column({ type: 'varchar', length: 12 })
  channel!: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';

  @Column({ type: 'varchar', length: 40, nullable: true })
  tableLabel!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  customerName!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  customerPhone!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  deliveryAddress!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  deliveryZoneId!: string | null;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  deliveryFeeMinor!: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'jsonb' })
  lines!: IncomingLine[];

  /** The menu total, worked out like the till does; the till's receipt is what counts. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  totalMinor!: number;

  /** Service charge in the total, at the branch's rate when the order was placed. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  serviceChargeMinor!: number;

  @Column({ type: 'varchar', length: 10, default: 'NEW' })
  status!: IncomingStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  rejectReason!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  terminalId!: string | null;

  @Column({ type: 'varchar', length: 36, nullable: true })
  posOrderId!: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  receiptNo!: string | null;

  /** sha256 of the customer's tracking link (online orders). */
  @Column({ type: 'varchar', length: 64, nullable: true })
  trackingHash!: string | null;

  @Column({ type: 'timestamptz' })
  placedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  /** Ordered for later: the till sees it shortly before it is to be made. */
  @Column({ type: 'timestamptz', nullable: true })
  scheduledFor!: Date | null;

  /** The signed-in customer (online accounts). */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  customerId!: string | null;

  /** A voucher the customer wants to use; checked when placed, applied by the till at payment. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  voucherCode!: string | null;

  /** Points the signed-in customer wants to use; checked when placed, applied by the till at payment. */
  @Column({ type: 'int', default: 0 })
  pointsToRedeem!: number;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  pointsValueMinor!: number;
}

/** An area a branch delivers to, with its fee. Areas are plain text (towns or streets). */
@Entity('delivery_zone')
@Index('IDX_DELIVERY_ZONE_BRANCH', ['tenantId', 'branchId'])
export class DeliveryZoneEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  areas!: string | null;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  feeMinor!: number;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  minOrderMinor!: number;

  @Column({ type: 'boolean', default: true })
  active!: boolean;
}

@Entity('delivery_driver')
@Index('IDX_DRIVER_TENANT', ['tenantId'])
export class DeliveryDriverEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  branchId!: string | null;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone!: string | null;

  @Column({ type: 'boolean', default: true })
  active!: boolean;
}

export type DeliveryStatus = 'WAITING' | 'ASSIGNED' | 'PICKED_UP' | 'DELIVERED' | 'FAILED';

/** One delivery: who takes it, and the cash they bring back. */
@Entity('delivery_job')
@Index('IDX_DELIVERY_JOB_BRANCH', ['tenantId', 'branchId', 'createdAt'])
@Index('UQ_DELIVERY_JOB_INCOMING', ['tenantId', 'incomingOrderId'], { unique: true, where: '"incomingOrderId" IS NOT NULL' })
@Check('CHK_DELIVERY_JOB_STATUS', `"status" IN ('WAITING', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'FAILED')`)
@Check('CHK_DELIVERY_JOB_MONEY', `"feeMinor" >= 0 AND "collectMinor" >= 0 AND ("collectedMinor" IS NULL OR "collectedMinor" >= 0)`)
export class DeliveryJobEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  incomingOrderId!: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  receiptNo!: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  customerName!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  customerPhone!: string | null;

  @Column({ type: 'varchar', length: 300 })
  address!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  zoneId!: string | null;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  feeMinor!: number;

  /** Cash the driver should collect at the door (0 when already paid). */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  collectMinor!: number;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  collectedMinor!: number | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  driverId!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'WAITING' })
  status!: DeliveryStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  failReason!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  pickedUpAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;
}

/** A one-time code emailed to a customer signing in to order online. */
@Entity('customer_login_code')
@Index('IDX_CUSTOMER_LOGIN_EMAIL', ['tenantId', 'email', 'createdAt'])
export class CustomerLoginCodeEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 254 })
  email!: string;

  @Column({ type: 'varchar', length: 64 })
  codeHash!: string;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'int', default: 0 })
  tries!: number;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt!: Date | null;
}

/** A customer signed in to a restaurant's online store (30 days). */
@Entity('customer_session')
@Index('UQ_CUSTOMER_SESSION_TOKEN', ['tokenHash'], { unique: true })
export class CustomerSessionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @Column({ type: 'varchar', length: 64 })
  tokenHash!: string;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;
}

export const ORDERING_ENTITIES = [OrderingSettingsEntity, OrderingDeviceEntity, IncomingOrderEntity, DeliveryZoneEntity, DeliveryDriverEntity, DeliveryJobEntity, CustomerLoginCodeEntity, CustomerSessionEntity];

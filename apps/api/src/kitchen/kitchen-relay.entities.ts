import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/** A kitchen ticket as a till sends it to the cloud relay: checked and trimmed on arrival. */
export interface RelayTicket {
  id: string;
  orderId: string;
  station: string;
  number: number;
  kind: 'NEW' | 'CANCEL';
  status: 'NEW' | 'PREPARING' | 'READY' | 'DONE';
  createdAt: string;
  startedAt: string | null;
  readyAt: string | null;
  receiptNo: string;
  channel: string;
  tableLabel: string | null;
  customerName: string | null;
  lines: { id: string; quantity: number; name: string; variantName: string | null; modifiers: string[]; note: string | null; voided: boolean }[];
}

/**
 * A kitchen screen that reads tickets through DineFlow Cloud, for when the
 * shop network or the hub till is down. Only a hash of its token is kept.
 */
@Entity('kitchen_screen')
@Index('UQ_KITCHEN_SCREEN_TOKEN', ['tokenHash'], { unique: true })
@Index('IDX_KITCHEN_SCREEN_BRANCH', ['tenantId', 'branchId'])
export class KitchenScreenEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 40 })
  name!: string;

  @Column({ type: 'varchar', length: 64 })
  tokenHash!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  createdBy!: string;

  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt!: Date | null;
}

/**
 * One till's open kitchen tickets, as it last sent them (every few seconds),
 * and the bumps screens made that the till has not taken on yet.
 */
@Entity('kitchen_relay')
@Index('UQ_KITCHEN_RELAY_TERMINAL', ['tenantId', 'terminalId'], { unique: true })
@Index('IDX_KITCHEN_RELAY_BRANCH', ['tenantId', 'branchId', 'receivedAt'])
export class KitchenRelayEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  terminalId!: string;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  tickets!: RelayTicket[];

  /** ticket id to the status a screen moved it to. */
  @Column({ type: 'jsonb', default: () => "'{}'" })
  pending!: Record<string, RelayTicket['status']>;

  @Column({ type: 'timestamptz' })
  receivedAt!: Date;
}

export const KITCHEN_RELAY_ENTITIES = [KitchenScreenEntity, KitchenRelayEntity];

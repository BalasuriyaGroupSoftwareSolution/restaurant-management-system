import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/** What a till shows its customer, checked and trimmed on arrival. The till never sends names, phones, addresses or notes. */
export type SharedCustomerView =
  | { kind: 'IDLE'; businessName: string | null; branchName: string | null }
  | {
      kind: 'ORDER' | 'PAYING' | 'PAID';
      businessName: string | null;
      branchName: string | null;
      currencyCode: string;
      receiptNo: string;
      lines: { id: string; quantity: number; name: string; detail: string; free: boolean; amountMinor: number }[];
      itemCount: number;
      discountMinor: number;
      taxAddedMinor: number;
      serviceChargeMinor: number;
      serviceChargeBasisPoints: number;
      totalMinor: number;
      paidMinor: number;
      dueMinor: number;
      cashReceivedMinor: number;
      changeMinor: number;
    };

/**
 * The customer display of one till, for a phone or tablet that shows it
 * through DineFlow Cloud. One row per till; only a hash of the link's token
 * is kept.
 */
@Entity('customer_display')
@Index('UQ_CUSTOMER_DISPLAY_TERMINAL', ['tenantId', 'terminalId'], { unique: true })
@Index('UQ_CUSTOMER_DISPLAY_TOKEN', ['tokenHash'], { unique: true })
export class CustomerDisplayEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  terminalId!: string;

  @Column({ type: 'varchar', length: 64 })
  tokenHash!: string;

  @Column({ type: 'jsonb', nullable: true })
  view!: SharedCustomerView | null;

  /** When the till last sent; a till that went quiet stops showing its bill. */
  @Column({ type: 'timestamptz', nullable: true })
  receivedAt!: Date | null;

  /** When a screen last asked. */
  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt!: Date | null;
}

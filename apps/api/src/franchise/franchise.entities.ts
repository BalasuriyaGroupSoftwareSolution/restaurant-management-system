import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { moneyTransformer } from '../catalog/entities/money.transformer.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/**
 * An agreement between a franchisor (the owning tenant) and a franchisee,
 * which is its own restaurant account. The link only exists once the
 * franchisee's owner accepts the invite code; until then the franchisor
 * sees nothing of theirs.
 */
@Entity('franchise_agreement')
@Index('UQ_FRANCHISE_INVITE', ['inviteHash'], { unique: true, where: `"inviteHash" IS NOT NULL` })
@Index('UQ_FRANCHISE_ACTIVE_FRANCHISEE', ['franchiseeTenantId'], { unique: true, where: `"status" = 'ACTIVE'` })
@Check('CHK_FRANCHISE_STATUS', `"status" IN ('INVITED', 'ACTIVE', 'ENDED')`)
@Check('CHK_FRANCHISE_RATES', `"royaltyBp" BETWEEN 0 AND 5000 AND "marketingBp" BETWEEN 0 AND 5000 AND "monthlyFeeMinor" >= 0`)
export class FranchiseAgreementEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 120 })
  franchiseeName!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  franchiseeTenantId!: string | null;

  /** SHA-256 of the invite code; cleared once accepted. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  inviteHash!: string | null;

  /** Royalty on sales without VAT, in hundredths of a percent (600 = 6%). */
  @Column({ type: 'int' })
  royaltyBp!: number;

  /** Marketing fund contribution, same unit. */
  @Column({ type: 'int', default: 0 })
  marketingBp!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  monthlyFeeMinor!: number;

  @Column({ type: 'date' })
  startsOn!: string;

  @Column({ type: 'varchar', length: 10, default: 'INVITED' })
  status!: 'INVITED' | 'ACTIVE' | 'ENDED';

  @Column({ type: 'timestamptz', nullable: true })
  acceptedAt!: Date | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  acceptedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt!: Date | null;

  /** The head-office menu version the franchisee last took in, and when. */
  @Column({ type: 'int', nullable: true })
  menuVersion!: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  menuAppliedAt!: Date | null;
}

/**
 * The royalty for one franchisee and month. A draft can be worked out
 * again; once issued it never changes.
 */
@Entity('royalty_statement')
@Index('UQ_ROYALTY_PERIOD', ['agreementId', 'period'], { unique: true })
@Check('CHK_ROYALTY_STATUS', `"status" IN ('DRAFT', 'ISSUED')`)
export class RoyaltyStatementEntity extends TenantOwnedEntity {
  /** tenantId is the franchisor. */
  @Column({ type: 'varchar', length: ID_LENGTH })
  franchiseeTenantId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  agreementId!: string;

  /** YYYY-MM. */
  @Column({ type: 'varchar', length: 7 })
  period!: string;

  @Column({ type: 'int' })
  orders!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  netSalesMinor!: number;

  @Column({ type: 'int' })
  royaltyBp!: number;

  @Column({ type: 'int' })
  marketingBp!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  royaltyMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  marketingMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  monthlyFeeMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  totalMinor!: number;

  @Column({ type: 'varchar', length: 8, default: 'DRAFT' })
  status!: 'DRAFT' | 'ISSUED';

  @Column({ type: 'timestamptz', nullable: true })
  issuedAt!: Date | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  issuedBy!: string | null;
}

/** One item of the head office's menu, as sent to franchisees. */
export interface CentralMenu {
  categories: { ref: string; name: string; sortOrder: number; color: string | null }[];
  groups: { ref: string; name: string; minSelect: number; maxSelect: number; modifiers: { ref: string; name: string; priceMinor: number; sortOrder: number }[] }[];
  products: {
    ref: string;
    categoryRef: string;
    name: string;
    description: string | null;
    taxCategory: string;
    priceMode: string;
    unitCode: string;
    priceMinor: number;
    sortOrder: number;
    kitchenStation: string | null;
    option1Name: string | null;
    option2Name: string | null;
    variants: { ref: string; name: string; priceMinor: number; sortOrder: number; option1: string | null; option2: string | null }[];
    groupRefs: string[];
  }[];
}

/**
 * A version of the head office's menu, sent to every franchisee. It never
 * changes once sent; each franchisee chooses when to take it in.
 */
@Entity('franchise_menu_release')
@Index('UQ_FRANCHISE_MENU_VERSION', ['tenantId', 'version'], { unique: true })
export class FranchiseMenuReleaseEntity extends TenantOwnedEntity {
  @Column({ type: 'int' })
  version!: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'jsonb' })
  menu!: CentralMenu;

  @Column({ type: 'int' })
  productCount!: number;

  @Column({ type: 'varchar', length: ID_LENGTH })
  publishedBy!: string;
}

/**
 * Which of the franchisee's own menu rows came from which head-office row,
 * so the next version updates them instead of adding copies. tenantId is
 * the franchisee.
 */
@Entity('franchise_menu_link')
@Index('UQ_FRANCHISE_MENU_LINK', ['tenantId', 'kind', 'sourceRef'], { unique: true })
@Check('CHK_FRANCHISE_MENU_LINK_KIND', `"kind" IN ('CATEGORY', 'GROUP', 'MODIFIER', 'PRODUCT', 'VARIANT')`)
export class FranchiseMenuLinkEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 10 })
  kind!: 'CATEGORY' | 'GROUP' | 'MODIFIER' | 'PRODUCT' | 'VARIANT';

  @Column({ type: 'varchar', length: ID_LENGTH })
  sourceRef!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  localId!: string;
}

export const FRANCHISE_ENTITIES = [FranchiseAgreementEntity, RoyaltyStatementEntity, FranchiseMenuReleaseEntity, FranchiseMenuLinkEntity];

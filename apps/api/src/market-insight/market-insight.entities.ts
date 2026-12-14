import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { moneyTransformer } from '../catalog/entities/money.transformer.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/**
 * Another restaurant the owner keeps an eye on. Everything about it is
 * public information the owner typed in; DineFlow never gathers or holds
 * other restaurants' private data.
 */
@Entity('market_competitor')
@Index('UQ_MARKET_COMPETITOR_NAME', ['tenantId', 'name'], { unique: true })
export class MarketCompetitorEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  area!: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  cuisine!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  notes!: string | null;

  @Column({ type: 'boolean', default: true })
  active!: boolean;
}

export const MARKET_SOURCES = ['MENU', 'WEBSITE', 'DELIVERY_APP', 'VISIT', 'ADVERT', 'OTHER'] as const;
export type MarketSource = (typeof MARKET_SOURCES)[number];

/** A price seen publicly (on a menu, website, delivery app or a visit), with where and when. */
@Entity('market_price')
@Index('IDX_MARKET_PRICE_PRODUCT', ['tenantId', 'productId', 'observedOn'])
@Index('IDX_MARKET_PRICE_COMPETITOR', ['tenantId', 'competitorId', 'observedOn'])
@Check('CHK_MARKET_PRICE_SOURCE', `"source" IN ('MENU', 'WEBSITE', 'DELIVERY_APP', 'VISIT', 'ADVERT', 'OTHER')`)
@Check('CHK_MARKET_PRICE_AMOUNT', `"priceMinor" > 0`)
export class MarketPriceEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  competitorId!: string;

  /** Their name for the dish. */
  @Column({ type: 'varchar', length: 120 })
  itemName!: string;

  /** Our dish it compares with, if any. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  productId!: string | null;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  priceMinor!: number;

  @Column({ type: 'date' })
  observedOn!: string;

  @Column({ type: 'varchar', length: 16 })
  source!: MarketSource;

  /** Where exactly: a web address, the app's name, "visited". */
  @Column({ type: 'varchar', length: 300, nullable: true })
  sourceNote!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  enteredBy!: string;
}

export const MARKET_INSIGHT_ENTITIES = [MarketCompetitorEntity, MarketPriceEntity];

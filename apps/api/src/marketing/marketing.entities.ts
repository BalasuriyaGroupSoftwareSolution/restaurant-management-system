import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

export const CAMPAIGN_CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP'] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];
export type CampaignStatus = 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED';

/**
 * A marketing message to customers who agreed to hear from the restaurant,
 * all of them or one customer group. Once sent it cannot be changed.
 */
@Entity('campaign')
@Index('IDX_CAMPAIGN_TENANT_CREATED', ['tenantId', 'createdAt'])
@Check('CHK_CAMPAIGN_CHANNEL', `"channel" IN ('EMAIL', 'SMS', 'WHATSAPP')`)
@Check('CHK_CAMPAIGN_STATUS', `"status" IN ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED')`)
@Index('IDX_CAMPAIGN_DUE', ['status', 'scheduledAt'])
export class CampaignEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 10 })
  channel!: CampaignChannel;

  /** A customer group key; null means every customer who agreed. */
  @Column({ type: 'varchar', length: 24, nullable: true })
  segmentKey!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  subject!: string | null;

  /** Plain text; {name} becomes the customer's first name. */
  @Column({ type: 'varchar', length: 4000 })
  body!: string;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status!: CampaignStatus;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  sentBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'int', default: 0 })
  recipientCount!: number;

  @Column({ type: 'int', default: 0 })
  failedCount!: number;

  /** When it goes out (background sending). Set when sent now or scheduled. */
  @Column({ type: 'timestamptz', nullable: true })
  scheduledAt!: Date | null;

  /** Set on the daily campaigns an automation makes. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  automationId!: string | null;
}

export const AUTOMATION_KINDS = ['BIRTHDAY', 'WIN_BACK'] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];

/**
 * An automatic email the restaurant switched on: a birthday greeting on the
 * customer's birthday, or a win-back note to a regular who has not been
 * back for a while. Runs once a day; each run is kept as a campaign.
 */
@Entity('campaign_automation')
@Index('UQ_CAMPAIGN_AUTOMATION', ['tenantId', 'kind'], { unique: true })
@Check('CHK_CAMPAIGN_AUTOMATION_KIND', `"kind" IN ('BIRTHDAY', 'WIN_BACK')`)
export class CampaignAutomationEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 12 })
  kind!: AutomationKind;

  @Column({ type: 'boolean', default: false })
  active!: boolean;

  @Column({ type: 'varchar', length: 150 })
  subject!: string;

  @Column({ type: 'varchar', length: 4000 })
  body!: string;

  /** WIN_BACK: no purchase for at least this many days. */
  @Column({ type: 'int', default: 60 })
  inactiveDays!: number;

  /** The restaurant's local date of the last run. */
  @Column({ type: 'date', nullable: true })
  lastRunOn!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  updatedBy!: string | null;
}

/** One customer's copy of a campaign, with the token for the unsubscribe link. */
@Entity('campaign_message')
@Index('IDX_CAMPAIGN_MESSAGE_CAMPAIGN', ['tenantId', 'campaignId'])
@Index('UQ_CAMPAIGN_MESSAGE_TOKEN', ['token'], { unique: true })
@Index('UQ_CAMPAIGN_MESSAGE_CUSTOMER', ['campaignId', 'customerId'], { unique: true })
@Check('CHK_CAMPAIGN_MESSAGE_STATUS', `"status" IN ('SENT', 'FAILED')`)
export class CampaignMessageEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  campaignId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @Column({ type: 'varchar', length: 254 })
  address!: string;

  @Column({ type: 'varchar', length: 10 })
  status!: 'SENT' | 'FAILED';

  @Column({ type: 'varchar', length: 300, nullable: true })
  error!: string | null;

  @Column({ type: 'varchar', length: 48 })
  token!: string;

  @Column({ type: 'timestamptz', nullable: true })
  unsubscribedAt!: Date | null;
}

export const MARKETING_ENTITIES = [CampaignEntity, CampaignMessageEntity, CampaignAutomationEntity];

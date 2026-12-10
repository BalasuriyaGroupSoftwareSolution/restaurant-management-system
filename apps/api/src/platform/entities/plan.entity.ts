import { Column, Entity } from 'typeorm';
import { BaseEntity } from '../../base.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/** A plan Balasuriya Group sells, with its prices and limits. Edited in Platform > Plans. */
@Entity('plan')
export class PlanEntity extends BaseEntity {
  /** Short fixed code, e.g. STARTER. Used by PLATFORM_TRIAL_PLAN. */
  @Column({ type: 'varchar', length: 24, unique: true })
  code!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'char', length: 3, default: 'LKR' })
  currencyCode!: string;

  /** Minor units (cents). 490000 = LKR 4,900.00. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  monthlyPriceMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  yearlyPriceMinor!: number;

  /** null = no limit. */
  @Column({ type: 'int', nullable: true })
  maxBranches!: number | null;

  /** null = no limit. Counts tills that are not disabled or lost. */
  @Column({ type: 'int', nullable: true })
  maxTerminals!: number | null;

  /** Bullet points shown to customers. Not enforced by the code. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  features!: string[];

  /** Inactive plans cannot be chosen for new subscriptions; existing ones keep them. */
  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;
}

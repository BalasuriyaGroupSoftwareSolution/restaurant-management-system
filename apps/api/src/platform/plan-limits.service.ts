import { ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource, In, Not } from 'typeorm';
import { TerminalStatus, type PlanUsage } from '@dineflow/shared-types';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { PlanEntity } from './entities/plan.entity.js';

/** Tills that count towards the plan: everything not taken out of service. */
const COUNTED_TERMINALS = Not(In([TerminalStatus.DISABLED, TerminalStatus.LOST]));

/**
 * Plan limits. Limits block NEW branches and tills only: nothing already
 * running is stopped, even after a downgrade.
 * A restaurant with no subscription has no limits.
 */
@Injectable()
export class PlanLimitsService {
  constructor(private readonly dataSource: DataSource) {}

  async usage(tenantId: string): Promise<PlanUsage> {
    const [branches, terminals] = await Promise.all([
      this.dataSource.getRepository(BranchEntity).count({ where: { tenantId, active: true } }),
      this.dataSource.getRepository(TerminalEntity).count({ where: { tenantId, status: COUNTED_TERMINALS } }),
    ]);
    return { branches, terminals };
  }

  private async planFor(tenantId: string): Promise<PlanEntity | null> {
    const sub = await this.dataSource.getRepository(SubscriptionEntity).findOne({ where: { tenantId }, relations: { plan: true } });
    return sub?.plan ?? null;
  }

  /** Call before adding a branch or switching an inactive branch back on. */
  async assertCanAddBranch(tenantId: string): Promise<void> {
    const plan = await this.planFor(tenantId);
    if (!plan || plan.maxBranches === null) return;
    const { branches } = await this.usage(tenantId);
    if (branches >= plan.maxBranches) {
      throw new ForbiddenException(
        `Your ${plan.name} plan allows ${plural(plan.maxBranches, 'branch', 'branches')}. ` +
          'Switch off a branch you no longer use, or ask Balasuriya Group to move you to a bigger plan.',
      );
    }
  }

  /** Call before adding a till. */
  async assertCanAddTerminal(tenantId: string): Promise<void> {
    const plan = await this.planFor(tenantId);
    if (!plan || plan.maxTerminals === null) return;
    const { terminals } = await this.usage(tenantId);
    if (terminals >= plan.maxTerminals) {
      throw new ForbiddenException(
        `Your ${plan.name} plan allows ${plural(plan.maxTerminals, 'till', 'tills')}. ` +
          'Disable a till you no longer use, or ask Balasuriya Group to move you to a bigger plan.',
      );
    }
  }
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

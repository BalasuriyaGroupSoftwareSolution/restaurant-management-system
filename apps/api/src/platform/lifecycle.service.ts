import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { SubscriptionEventType, SubscriptionStatus } from '@dineflow/shared-types';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { dailyTransition, reminderDue } from './lifecycle.js';
import { applyStatus, logEvent } from './subscription-writer.js';
import { PlatformNotifier } from './platform-notifier.service.js';
import { SubscriptionService } from './subscription.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';

export interface DailyCheckResult {
  checked: number;
  changes: { tenantId: string; from: SubscriptionStatus; to: SubscriptionStatus }[];
  reminders: string[];
}

/**
 * The daily status check (scheduler job "subscription-daily-check", 00:30 Sri
 * Lanka time). Moves TRIAL/ACTIVE past their end date to PAST_DUE, and
 * PAST_DUE past its grace end to SUSPENDED, and emails owners. It never
 * touches SUSPENDED or CANCELLED: only a person reactivates.
 * Safe to run more than once a day: it only acts on what is due.
 */
@Injectable()
export class LifecycleService {
  private readonly logger = new Logger(LifecycleService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly subscriptions: SubscriptionService,
    private readonly notifier: PlatformNotifier,
    @Optional() private readonly entitlements?: EntitlementsService,
  ) {}

  async runDailyCheck(now = new Date()): Promise<DailyCheckResult> {
    const { graceDays, reminderDays } = this.subscriptions.settings();
    const candidates = await this.dataSource.getRepository(SubscriptionEntity).find({
      select: { id: true },
      where: { status: In([SubscriptionStatus.TRIAL, SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE]) },
    });
    const result: DailyCheckResult = { checked: candidates.length, changes: [], reminders: [] };

    for (const { id } of candidates) {
      try {
        const outcome = await this.dataSource.transaction(async (manager) => {
          const sub = await manager.findOne(SubscriptionEntity, { where: { id }, lock: { mode: 'pessimistic_write' } });
          if (!sub) return null;
          const start = sub.status;
          // Up to two steps, so a check that did not run for a while still catches up (ACTIVE -> PAST_DUE -> SUSPENDED).
          for (let step = 0; step < 2; step++) {
            const t = dailyTransition(sub, now, graceDays);
            if (!t) break;
            await applyStatus(manager, sub, t.to, t.graceEndsAt, { userId: null, reason: t.reason });
          }
          let remindFor: Date | null = null;
          if (sub.status === start) {
            remindFor = reminderDue(sub, now, reminderDays);
            if (remindFor) {
              sub.reminderSentFor = remindFor;
              await manager.save(sub);
              await logEvent(manager, sub, SubscriptionEventType.REMINDER_SENT, {
                userId: null,
                reason: `Payment reminder: ${sub.status === SubscriptionStatus.TRIAL ? 'trial' : 'paid period'} ends soon`,
              }, { data: { endsAt: remindFor.toISOString() } });
            }
          }
          return { sub, start, remindFor };
        });
        if (!outcome) continue;
        const { sub, start, remindFor } = outcome;
        if (sub.status !== start) {
          result.changes.push({ tenantId: sub.tenantId, from: start, to: sub.status });
          await this.notifier.statusChanged(sub.tenantId, sub.status, sub.graceEndsAt);
        } else if (remindFor) {
          result.reminders.push(sub.tenantId);
          await this.notifier.paymentDueSoon(sub.tenantId, sub.status, remindFor);
        }
      } catch (error) {
        // One bad row must not stop the check for everyone else.
        this.logger.error(`Daily subscription check failed for subscription ${id}: ${(error as Error).message}`);
      }
    }
    // Add-ons and feature trials past their end date (voucher work, stage 2).
    try {
      const expired = (await this.entitlements?.expireDue(now)) ?? 0;
      if (expired > 0) this.logger.log(`Daily check: ${expired} add-ons or feature trials expired`);
    } catch (error) {
      this.logger.error(`Add-on expiry check failed: ${(error as Error).message}`);
    }
    if (result.changes.length > 0 || result.reminders.length > 0) {
      this.logger.log(`Daily subscription check: ${result.changes.length} status changes, ${result.reminders.length} reminders`);
    }
    return result;
  }
}

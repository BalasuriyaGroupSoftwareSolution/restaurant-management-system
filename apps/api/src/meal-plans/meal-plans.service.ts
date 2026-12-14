import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { localDateOf } from '../reservations/zoned-time.js';
import { MealPlanEntity, MealPlanSubscriptionEntity, MealPlanUseEntity } from './meal-plans.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const digits = (p: string) => p.replace(/\D/g, '');
const clean = (v: string | null | undefined, max: number) => v?.trim().slice(0, max) || null;

export interface PlanInput {
  name: string;
  description?: string | null;
  meals: number;
  validDays: number;
  priceMinor: number;
  active?: boolean;
}
export interface SellInput {
  planId: string;
  customerName: string;
  customerPhone: string;
  paidMinor: number;
  paymentMethod: 'CASH' | 'CARD' | 'BANK';
  paymentReference?: string | null;
  startsOn?: string | null;
  autoRenew?: boolean;
}

/** Renewals are set up this many days before a plan ends. */
export const RENEW_DAYS_AHEAD = 3;

/**
 * Meal plans (Phase 7): prepaid bundles of meals. Staff sell a plan, then
 * record each meal the customer takes. Uses are never edited; a mistake is
 * put right with a reversing row. The money is recorded here for follow-up;
 * the tax invoice for a plan is issued from the till as usual.
 */
@Injectable()
export class MealPlansService {
  private readonly logger = new Logger(MealPlansService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  private planView(p: MealPlanEntity) {
    return { id: p.id, name: p.name, description: p.description, meals: p.meals, validDays: p.validDays, priceMinor: p.priceMinor, active: p.active };
  }

  async plans(ctx: TenantContext) {
    const rows = await this.dataSource.getRepository(MealPlanEntity).find({ where: { tenantId: ctx.tenantId }, order: { active: 'DESC', name: 'ASC' } });
    return rows.map((p) => this.planView(p));
  }

  async savePlan(ctx: TenantContext, id: string | null, input: PlanInput) {
    if (!input.name.trim()) throw new BadRequestException('Give the plan a name');
    if (!Number.isInteger(input.meals) || input.meals < 1 || input.meals > 1000) throw new BadRequestException('Meals: 1 to 1000');
    if (!Number.isInteger(input.validDays) || input.validDays < 1 || input.validDays > 366) throw new BadRequestException('Valid for 1 to 366 days');
    if (!Number.isSafeInteger(input.priceMinor) || input.priceMinor < 0) throw new BadRequestException('Price must be 0 or more');
    return this.dataSource.transaction(async (m) => {
      const clash = await m.findOne(MealPlanEntity, { where: { tenantId: ctx.tenantId, name: input.name.trim() } });
      if (clash && clash.id !== id) throw new ConflictException('There is already a plan with this name');
      let p: MealPlanEntity;
      const fields = { name: input.name.trim(), description: clean(input.description, 300), meals: input.meals, validDays: input.validDays, priceMinor: input.priceMinor, active: input.active ?? true };
      if (id) {
        const found = await m.findOne(MealPlanEntity, { where: { tenantId: ctx.tenantId, id } });
        if (!found) throw new NotFoundException('Plan not found');
        p = await m.save(Object.assign(found, fields));
      } else p = await m.save(m.create(MealPlanEntity, { tenantId: ctx.tenantId, ...fields }));
      await this.audit.record(ctx, { action: id ? 'meal_plan.update' : 'meal_plan.create', entityType: 'meal_plan', entityId: p.id, detail: fields }, m);
      return this.planView(p);
    });
  }

  private async today(tenantId: string, branchId: string) {
    const [b, t] = await Promise.all([this.dataSource.getRepository(BranchEntity).findOneBy({ tenantId, id: branchId }), this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId })]);
    if (!b) throw new NotFoundException('Branch not found');
    return localDateOf(new Date(), b.timeZone ?? t.timeZone);
  }

  private subView(s: MealPlanSubscriptionEntity, today: string) {
    const left = s.mealsTotal - s.mealsUsed;
    const state = s.status === 'CANCELLED' ? 'CANCELLED' : s.status === 'AWAITING_PAYMENT' ? 'AWAITING_PAYMENT' : today > s.endsOn ? 'EXPIRED' : today < s.startsOn ? 'NOT_STARTED' : left <= 0 ? 'USED_UP' : 'ACTIVE';
    return { id: s.id, number: s.number, planName: s.planName, branchId: s.branchId, customerId: s.customerId, customerName: s.customerName, customerPhone: s.customerPhone, mealsTotal: s.mealsTotal, mealsUsed: s.mealsUsed, mealsLeft: left, paidMinor: s.paidMinor, paymentMethod: s.paymentMethod, startsOn: s.startsOn, endsOn: s.endsOn, state, cancelReason: s.cancelReason, autoRenew: s.autoRenew, renewalOf: s.renewalOf, dueMinor: s.dueMinor, createdAt: s.createdAt.toISOString() };
  }

  /** Plans sold at a branch, or found by phone or number anywhere in the restaurant. */
  async subscriptions(ctx: TenantContext, branchId: string, search?: string) {
    assertBranchAccess(ctx, branchId);
    const today = await this.today(ctx.tenantId, branchId);
    const qb = this.dataSource.getRepository(MealPlanSubscriptionEntity).createQueryBuilder('s').where('s."tenantId" = :t', { t: ctx.tenantId });
    const q = search?.trim();
    if (q) {
      const d = digits(q);
      qb.andWhere(`(upper(s.number) = :n${d.length >= 6 ? ` OR regexp_replace(s."customerPhone", '\\D', '', 'g') LIKE :p` : ''})`, { n: q.toUpperCase(), p: `%${d.slice(-9)}` });
    } else qb.andWhere('s."branchId" = :b', { b: branchId });
    const rows = await qb.orderBy('s."createdAt"', 'DESC').take(300).getMany();
    return rows.map((s) => this.subView(s, today));
  }

  private async nextNumber(m: EntityManager, tenantId: string) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`meal-plan-number:${tenantId}`]);
    const [row] = (await m.query(`SELECT count(*)::int AS n FROM meal_plan_subscription WHERE "tenantId" = $1`, [tenantId])) as { n: number }[];
    return `MP-${String((row?.n ?? 0) + 1).padStart(5, '0')}`;
  }

  async sell(ctx: TenantContext, branchId: string, input: SellInput) {
    assertBranchAccess(ctx, branchId);
    if (!input.customerName.trim() || digits(input.customerPhone).length < 7) throw new BadRequestException('Name and a phone number are needed');
    if (!Number.isSafeInteger(input.paidMinor) || input.paidMinor < 0) throw new BadRequestException('Amount paid must be 0 or more');
    const today = await this.today(ctx.tenantId, branchId);
    const startsOn = input.startsOn || today;
    if (!DATE.test(startsOn) || startsOn < today) throw new BadRequestException('The plan cannot start before today');
    return this.dataSource.transaction(async (m) => {
      const plan = await m.findOne(MealPlanEntity, { where: { tenantId: ctx.tenantId, id: input.planId } });
      if (!plan || !plan.active) throw new NotFoundException('Plan not found or no longer sold');
      const phoneDigits = digits(input.customerPhone).slice(-9);
      const customer = phoneDigits.length >= 9 ? await m.createQueryBuilder(CustomerEntity, 'c').where('c."tenantId" = :t AND c."phoneNormalized" LIKE :p AND c."erasedAt" IS NULL', { t: ctx.tenantId, p: `%${phoneDigits}` }).getOne() : null;
      const s = await m.save(
        m.create(MealPlanSubscriptionEntity, {
          tenantId: ctx.tenantId,
          number: await this.nextNumber(m, ctx.tenantId),
          planId: plan.id,
          planName: plan.name,
          branchId,
          customerId: customer?.id ?? null,
          customerName: input.customerName.trim().slice(0, 120),
          customerPhone: input.customerPhone.trim().slice(0, 30),
          mealsTotal: plan.meals,
          mealsUsed: 0,
          paidMinor: input.paidMinor,
          paymentMethod: input.paymentMethod,
          paymentReference: clean(input.paymentReference, 60),
          startsOn,
          endsOn: addDays(startsOn, plan.validDays - 1),
          status: 'ACTIVE',
          cancelReason: null,
          autoRenew: !!input.autoRenew,
          renewalOf: null,
          dueMinor: 0,
          createdBy: ctx.staffMemberId ?? null,
        }),
      );
      await this.audit.record(ctx, { action: 'meal_plan.sell', entityType: 'meal_plan_subscription', entityId: s.id, detail: { number: s.number, plan: plan.name, paidMinor: s.paidMinor } }, m);
      return this.subView(s, today);
    });
  }

  private async locked(m: EntityManager, ctx: TenantContext, id: string) {
    const s = await m.findOne(MealPlanSubscriptionEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
    if (!s) throw new NotFoundException('Meal plan not found');
    return s;
  }

  /** Records meals taken at a branch. Any branch of the restaurant may serve a plan. */
  async use(ctx: TenantContext, id: string, branchId: string, meals: number, note?: string | null) {
    assertBranchAccess(ctx, branchId);
    if (!Number.isInteger(meals) || meals < 1 || meals > 20) throw new BadRequestException('1 to 20 meals at a time');
    const today = await this.today(ctx.tenantId, branchId);
    return this.dataSource.transaction(async (m) => {
      const s = await this.locked(m, ctx, id);
      const state = this.subView(s, today).state;
      if (state !== 'ACTIVE') throw new ConflictException(state === 'AWAITING_PAYMENT' ? 'This renewal is not paid yet' : state === 'EXPIRED' ? `This plan ended on ${s.endsOn}` : state === 'USED_UP' ? 'All meals on this plan are used' : state === 'NOT_STARTED' ? `This plan starts on ${s.startsOn}` : 'This plan was cancelled');
      if (s.mealsUsed + meals > s.mealsTotal) throw new ConflictException(`Only ${s.mealsTotal - s.mealsUsed} meals left`);
      const u = await m.save(m.create(MealPlanUseEntity, { tenantId: ctx.tenantId, subscriptionId: s.id, branchId, meals, reverses: null, note: clean(note, 200), createdBy: ctx.staffMemberId ?? null }));
      s.mealsUsed += meals;
      await m.save(s);
      await this.audit.record(ctx, { action: 'meal_plan.use', entityType: 'meal_plan_subscription', entityId: s.id, detail: { meals, useId: u.id } }, m);
      return this.subView(s, today);
    });
  }

  /** Puts a wrongly recorded use right with a reversing row. */
  async reverseUse(ctx: TenantContext, useId: string, reason: string) {
    if (!reason.trim()) throw new BadRequestException('Say why');
    return this.dataSource.transaction(async (m) => {
      const u = await m.findOne(MealPlanUseEntity, { where: { tenantId: ctx.tenantId, id: useId } });
      if (!u || u.meals < 0) throw new NotFoundException('Use not found');
      assertBranchAccess(ctx, u.branchId);
      if (await m.exists(MealPlanUseEntity, { where: { tenantId: ctx.tenantId, reverses: u.id } })) throw new ConflictException('This was already put right');
      const s = await this.locked(m, ctx, u.subscriptionId);
      await m.save(m.create(MealPlanUseEntity, { tenantId: ctx.tenantId, subscriptionId: s.id, branchId: u.branchId, meals: -u.meals, reverses: u.id, note: reason.trim().slice(0, 200), createdBy: ctx.staffMemberId ?? null }));
      s.mealsUsed -= u.meals;
      await m.save(s);
      await this.audit.record(ctx, { action: 'meal_plan.reverse', entityType: 'meal_plan_subscription', entityId: s.id, detail: { useId: u.id, reason } }, m);
      return { ok: true };
    });
  }

  async history(ctx: TenantContext, id: string) {
    const s = await this.dataSource.getRepository(MealPlanSubscriptionEntity).findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!s) throw new NotFoundException('Meal plan not found');
    const uses = await this.dataSource.getRepository(MealPlanUseEntity).find({ where: { tenantId: ctx.tenantId, subscriptionId: id }, order: { createdAt: 'ASC' } });
    const branches = await this.dataSource.getRepository(BranchEntity).findBy({ tenantId: ctx.tenantId });
    const code = new Map(branches.map((b) => [b.id, b.code]));
    const reversed = new Set(uses.map((u) => u.reverses).filter(Boolean));
    return uses.map((u) => ({ id: u.id, at: u.createdAt.toISOString(), branchCode: code.get(u.branchId) ?? '', meals: u.meals, note: u.note, reversed: reversed.has(u.id), isReversal: !!u.reverses }));
  }

  async cancel(ctx: TenantContext, id: string, reason: string) {
    if (!reason.trim()) throw new BadRequestException('Say why, for example: refunded on request');
    return this.dataSource.transaction(async (m) => {
      const s = await this.locked(m, ctx, id);
      assertBranchAccess(ctx, s.branchId);
      if (s.status === 'CANCELLED') throw new ConflictException('Already cancelled');
      s.status = 'CANCELLED';
      s.autoRenew = false;
      s.cancelReason = reason.trim().slice(0, 300);
      await m.save(s);
      await this.audit.record(ctx, { action: 'meal_plan.cancel', entityType: 'meal_plan_subscription', entityId: s.id, detail: { reason, mealsLeft: s.mealsTotal - s.mealsUsed } }, m);
      return { ok: true };
    });
  }

  /** Switches renewal on or off. Off also cancels a renewal that is still waiting for payment. */
  async setAutoRenew(ctx: TenantContext, id: string, on: boolean) {
    return this.dataSource.transaction(async (m) => {
      const s = await this.locked(m, ctx, id);
      assertBranchAccess(ctx, s.branchId);
      if (s.status === 'CANCELLED') throw new ConflictException('This plan was cancelled');
      s.autoRenew = on;
      await m.save(s);
      if (!on) {
        const pending = await m.findOne(MealPlanSubscriptionEntity, { where: { tenantId: ctx.tenantId, renewalOf: s.id, status: 'AWAITING_PAYMENT' }, lock: { mode: 'pessimistic_write' } });
        if (pending) {
          pending.status = 'CANCELLED';
          pending.autoRenew = false;
          pending.cancelReason = 'Renewal switched off';
          await m.save(pending);
        }
      }
      await this.audit.record(ctx, { action: 'meal_plan.auto_renew', entityType: 'meal_plan_subscription', entityId: s.id, detail: { autoRenew: on } }, m);
      return this.subView(s, await this.today(ctx.tenantId, s.branchId));
    });
  }

  /** Takes payment for a renewal; the plan then runs from its start date or today, whichever is later. */
  async payRenewal(ctx: TenantContext, id: string, input: { paidMinor: number; paymentMethod: 'CASH' | 'CARD' | 'BANK'; paymentReference?: string | null }) {
    if (!Number.isSafeInteger(input.paidMinor) || input.paidMinor < 0) throw new BadRequestException('Amount paid must be 0 or more');
    return this.dataSource.transaction(async (m) => {
      const s = await this.locked(m, ctx, id);
      assertBranchAccess(ctx, s.branchId);
      if (s.status !== 'AWAITING_PAYMENT') throw new ConflictException('This plan is not waiting for payment');
      const today = await this.today(ctx.tenantId, s.branchId);
      const days = Math.round((Date.parse(s.endsOn) - Date.parse(s.startsOn)) / 86_400_000);
      if (s.startsOn < today) {
        s.startsOn = today;
        s.endsOn = addDays(today, days);
      }
      Object.assign(s, { status: 'ACTIVE', paidMinor: input.paidMinor, paymentMethod: input.paymentMethod, paymentReference: clean(input.paymentReference, 60), dueMinor: 0 });
      await m.save(s);
      await this.audit.record(ctx, { action: 'meal_plan.renewal_paid', entityType: 'meal_plan_subscription', entityId: s.id, detail: { paidMinor: input.paidMinor, method: input.paymentMethod } }, m);
      return this.subView(s, today);
    });
  }

  /**
   * Sets up the next period for every plan that renews by itself and is
   * about to end or has no meals left. The renewal waits for payment at
   * the counter (no card is kept on file), at the plan's current price.
   * Runs from the scheduler; safe to run again.
   */
  async renewDue(now = new Date()): Promise<{ renewed: number; skipped: number }> {
    const candidates = await this.dataSource.query(
      `SELECT s.id FROM meal_plan_subscription s
        WHERE s."autoRenew" = true AND s.status = 'ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM meal_plan_subscription r WHERE r."renewalOf" = s.id)
          AND (s."mealsUsed" >= s."mealsTotal" OR s."endsOn" <= ($1::date + $2::int))
        LIMIT 1000`,
      [now.toISOString().slice(0, 10), RENEW_DAYS_AHEAD + 1],
    ) as { id: string }[];
    let renewed = 0;
    let skipped = 0;
    for (const { id } of candidates) {
      try {
        const done = await this.dataSource.transaction(async (m) => {
          const s = await m.findOne(MealPlanSubscriptionEntity, { where: { id }, lock: { mode: 'pessimistic_write' } });
          if (!s || !s.autoRenew || s.status !== 'ACTIVE' || (await m.exists(MealPlanSubscriptionEntity, { where: { renewalOf: s.id } }))) return false;
          const [b, t] = await Promise.all([m.findOneBy(BranchEntity, { tenantId: s.tenantId, id: s.branchId }), m.findOneByOrFail(TenantEntity, { id: s.tenantId })]);
          const today = localDateOf(now, b?.timeZone ?? t.timeZone);
          const usedUp = s.mealsUsed >= s.mealsTotal;
          if (!usedUp && s.endsOn > addDays(today, RENEW_DAYS_AHEAD)) return false;
          const plan = await m.findOne(MealPlanEntity, { where: { tenantId: s.tenantId, id: s.planId } });
          if (!plan || !plan.active) {
            skipped += 1;
            return false;
          }
          const startsOn = usedUp ? (today > s.startsOn ? today : s.startsOn) : addDays(s.endsOn, 1) > today ? addDays(s.endsOn, 1) : today;
          await m.save(
            m.create(MealPlanSubscriptionEntity, {
              tenantId: s.tenantId,
              number: await this.nextNumber(m, s.tenantId),
              planId: plan.id,
              planName: plan.name,
              branchId: s.branchId,
              customerId: s.customerId,
              customerName: s.customerName,
              customerPhone: s.customerPhone,
              mealsTotal: plan.meals,
              mealsUsed: 0,
              paidMinor: 0,
              paymentMethod: s.paymentMethod,
              paymentReference: null,
              startsOn,
              endsOn: addDays(startsOn, plan.validDays - 1),
              status: 'AWAITING_PAYMENT',
              cancelReason: null,
              autoRenew: true,
              renewalOf: s.id,
              dueMinor: plan.priceMinor,
              createdBy: null,
            }),
          );
          return true;
        });
        if (done) renewed += 1;
      } catch (e) {
        this.logger.warn(`Meal plan ${id} renewal failed: ${(e as Error).message}`);
      }
    }
    return { renewed, skipped };
  }
}

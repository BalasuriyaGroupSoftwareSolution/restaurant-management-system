import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, LessThanOrEqual, type EntityManager } from 'typeorm';
import {
  FeatureRequestStatus,
  TenantFeatureSource,
  TenantFeatureStatus,
  type FeatureEntitlement,
  type FeatureLimits,
  type FeatureOffer,
} from '@dineflow/shared-types';
import { SubscriptionEntity } from '../platform/entities/subscription.entity.js';
import { PlanEntity } from '../platform/entities/plan.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import {
  EntitlementEventEntity,
  FeatureEntity,
  FeatureRequestEntity,
  FeatureUsageEntity,
  PlanFeatureEntity,
  TenantFeatureEntity,
} from './entities/entitlement.entities.js';
import { ALLOWED_TRANSITIONS, decide, limitOf, usagePeriod } from './entitlement-rules.js';

const CACHE_MS = 30_000;

export interface FeatureInput {
  key: string;
  name: string;
  description?: string;
  category?: string;
  addonAvailable?: boolean;
  addonMonthlyMinor?: number | null;
  trialDays?: number;
  limitKeys?: string[];
  active?: boolean;
  sortOrder?: number;
}

export interface TenantFeatureChange {
  status: TenantFeatureStatus;
  source?: TenantFeatureSource;
  endsAt?: string | null;
  /** Trial length in days; sets endsAt and source TRIAL. */
  trialDays?: number;
  priceMinor?: number | null;
  limits?: FeatureLimits;
  note?: string | null;
}

/**
 * The one place that answers "may this restaurant use this feature?".
 * Nothing else in the code checks plan names. Answers are kept for 30
 * seconds per restaurant and forgotten on every change made here.
 */
@Injectable()
export class EntitlementsService {
  private cache = new Map<string, { at: number; byKey: Map<string, FeatureEntitlement> }>();

  constructor(private readonly dataSource: DataSource) {}

  /* ---------------------------------- checks ---------------------------------- */

  async check(tenantId: string, key: string): Promise<FeatureEntitlement> {
    const all = await this.all(tenantId);
    return all.get(key) ?? decide({ key, feature: null, subscriptionStatus: null, planLimits: null, tenantFeature: null, now: new Date() });
  }

  async has(tenantId: string, key: string): Promise<boolean> {
    return (await this.check(tenantId, key)).allowed;
  }

  /** Throws 403 with a message the owner can act on. */
  async assert(tenantId: string, key: string): Promise<FeatureEntitlement> {
    const e = await this.check(tenantId, key);
    if (e.allowed) return e;
    const feature = await this.dataSource.getRepository(FeatureEntity).findOne({ where: { key } });
    const name = feature?.name ?? key;
    const why =
      e.reason === 'SUBSCRIPTION_INACTIVE'
        ? 'Your DineFlow subscription is not active. Open Billing to see how to pay.'
        : e.reason === 'SUSPENDED'
          ? `${name} has been switched off for your restaurant. Contact Balasuriya Group.`
          : `${name} is not part of your plan. Open Billing > Add-ons to ask for it.`;
    throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'FEATURE_NOT_ENABLED', feature: key, reason: e.reason, message: why });
  }

  /**
   * Refuses when `adding` more would go over a limit. `current` is what the
   * restaurant has now (for example active campaigns); for monthly limits pass
   * `monthlyMetric` and the month's usage is read here.
   */
  async assertLimit(tenantId: string, key: string, limit: string, adding: number, opts: { current?: number; monthlyMetric?: string; label: string }): Promise<void> {
    const e = await this.assert(tenantId, key);
    const max = limitOf(e, limit);
    if (max === null) return;
    const current = opts.monthlyMetric ? await this.usage(tenantId, key, opts.monthlyMetric) : (opts.current ?? 0);
    if (current + adding > max) {
      const left = Math.max(0, max - current);
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'FEATURE_LIMIT',
        feature: key,
        limit,
        max,
        current,
        message: `Your plan allows ${max} ${opts.label}${opts.monthlyMetric ? ' a month' : ''}; ${left} left. Ask Balasuriya Group for a higher limit.`,
      });
    }
  }

  async limit(tenantId: string, key: string, name: string): Promise<number | null> {
    return limitOf(await this.check(tenantId, key), name);
  }

  /** Every feature and whether it is on, for the website and the tills. */
  async all(tenantId: string): Promise<Map<string, FeatureEntitlement>> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.byKey;
    const [features, sub, rows] = await Promise.all([
      this.dataSource.getRepository(FeatureEntity).find(),
      this.dataSource.getRepository(SubscriptionEntity).findOne({ where: { tenantId } }),
      this.dataSource.getRepository(TenantFeatureEntity).find({ where: { tenantId } }),
    ]);
    const planRows = sub ? await this.dataSource.getRepository(PlanFeatureEntity).find({ where: { planId: sub.planId } }) : [];
    const planLimits = new Map(planRows.map((r) => [r.featureKey, r.limits ?? {}]));
    const tenantRows = new Map(rows.map((r) => [r.featureKey, r]));
    const now = new Date();
    const byKey = new Map<string, FeatureEntitlement>();
    for (const f of features) {
      byKey.set(f.key, decide({ key: f.key, feature: f, subscriptionStatus: sub?.status ?? null, planLimits: planLimits.get(f.key) ?? null, tenantFeature: tenantRows.get(f.key) ?? null, now }));
    }
    this.cache.set(tenantId, { at: Date.now(), byKey });
    return byKey;
  }

  /** Feature keys that are on: sent to tills at check-in so they hide what is off. */
  async enabledKeys(tenantId: string): Promise<string[]> {
    return [...(await this.all(tenantId)).values()].filter((e) => e.allowed).map((e) => e.key).sort();
  }

  forget(tenantId?: string) {
    if (tenantId) this.cache.delete(tenantId);
    else this.cache.clear();
  }

  /* ---------------------------------- usage ----------------------------------- */

  async usage(tenantId: string, key: string, metric: string, now = new Date()): Promise<number> {
    const row = await this.dataSource.getRepository(FeatureUsageEntity).findOne({ where: { tenantId, featureKey: key, metric, period: usagePeriod(now) } });
    return row?.amount ?? 0;
  }

  /** Adds to this month's usage, inside the caller's transaction so it counts only if the work is saved. */
  async addUsage(m: EntityManager, tenantId: string, key: string, metric: string, amount: number, now = new Date()): Promise<void> {
    await m.query(
      `INSERT INTO feature_usage (id, "tenantId", "featureKey", metric, period, amount) VALUES (substr(md5(random()::text), 1, 12), $1, $2, $3, $4, $5)
       ON CONFLICT ("tenantId", "featureKey", metric, period) DO UPDATE SET amount = feature_usage.amount + EXCLUDED.amount, "updatedAt" = now()`,
      [tenantId, key, metric, usagePeriod(now), amount],
    );
  }

  /* ------------------------------ restaurant side ------------------------------ */

  /** Billing > Add-ons: every feature, whether it is on, and what can be asked for. */
  async offers(tenantId: string): Promise<FeatureOffer[]> {
    const [features, all, rows, pending] = await Promise.all([
      this.dataSource.getRepository(FeatureEntity).find({ where: { active: true }, order: { sortOrder: 'ASC', key: 'ASC' } }),
      this.all(tenantId),
      this.dataSource.getRepository(TenantFeatureEntity).find({ where: { tenantId } }),
      this.dataSource.getRepository(FeatureRequestEntity).find({ where: { tenantId, status: FeatureRequestStatus.PENDING } }),
    ]);
    const tf = new Map(rows.map((r) => [r.featureKey, r]));
    const req = new Map(pending.map((r) => [r.featureKey, r.id]));
    return features.map((f) => ({
      key: f.key,
      name: f.name,
      description: f.description,
      category: f.category,
      entitlement: all.get(f.key)!,
      addonAvailable: f.addonAvailable,
      addonMonthlyMinor: f.addonMonthlyMinor,
      trialDays: f.trialDays,
      tenantStatus: tf.get(f.key)?.status ?? null,
      pendingRequestId: req.get(f.key) ?? null,
    }));
  }

  async request(tenantId: string, userId: string, key: string, note: string | null) {
    const feature = await this.dataSource.getRepository(FeatureEntity).findOne({ where: { key, active: true } });
    if (!feature) throw new NotFoundException('Feature not found');
    if (!feature.addonAvailable) throw new BadRequestException(`${feature.name} cannot be asked for as an add-on. Contact Balasuriya Group.`);
    if ((await this.check(tenantId, key)).allowed) throw new ConflictException(`${feature.name} is already on for your restaurant`);
    return this.dataSource.transaction(async (m) => {
      const open = await m.findOne(FeatureRequestEntity, { where: { tenantId, featureKey: key, status: FeatureRequestStatus.PENDING } });
      if (open) throw new ConflictException('You have already asked for this add-on. Balasuriya Group will answer soon.');
      const row = await m.save(FeatureRequestEntity, m.create(FeatureRequestEntity, { tenantId, featureKey: key, requestedBy: userId, note: note?.trim() || null, status: FeatureRequestStatus.PENDING }));
      const tf = await m.findOne(TenantFeatureEntity, { where: { tenantId, featureKey: key }, lock: { mode: 'pessimistic_write' } });
      if (!tf) {
        await m.save(TenantFeatureEntity, m.create(TenantFeatureEntity, { tenantId, featureKey: key, status: TenantFeatureStatus.REQUESTED, source: TenantFeatureSource.ADDON, limits: {} }));
      } else if (tf.status !== TenantFeatureStatus.SUSPENDED && ALLOWED_TRANSITIONS[tf.status]?.includes(TenantFeatureStatus.REQUESTED)) {
        tf.status = TenantFeatureStatus.REQUESTED;
        await m.save(tf);
      }
      await this.event(m, { tenantId, featureKey: key, action: 'addon.requested', actorUserId: userId, detail: { requestId: row.id, note: row.note } });
      this.forget(tenantId);
      return { id: row.id, status: row.status };
    });
  }

  async cancelRequest(tenantId: string, userId: string, requestId: string) {
    return this.dataSource.transaction(async (m) => {
      const row = await m.findOne(FeatureRequestEntity, { where: { tenantId, id: requestId } });
      if (!row) throw new NotFoundException('Request not found');
      if (row.status !== FeatureRequestStatus.PENDING) throw new ConflictException('This request has already been answered');
      Object.assign(row, { status: FeatureRequestStatus.CANCELLED, decidedBy: userId, decidedAt: new Date() });
      await m.save(row);
      await m.update(TenantFeatureEntity, { tenantId, featureKey: row.featureKey, status: In([TenantFeatureStatus.REQUESTED, TenantFeatureStatus.PENDING_APPROVAL]) }, { status: TenantFeatureStatus.CANCELLED });
      await this.event(m, { tenantId, featureKey: row.featureKey, action: 'addon.request_cancelled', actorUserId: userId, detail: { requestId } });
      this.forget(tenantId);
      return { ok: true };
    });
  }

  async requestsForTenant(tenantId: string) {
    return this.dataSource.getRepository(FeatureRequestEntity).find({ where: { tenantId }, order: { createdAt: 'DESC' }, take: 100 });
  }

  /* ------------------------------- platform side ------------------------------- */

  listFeatures() {
    return this.dataSource.getRepository(FeatureEntity).find({ order: { sortOrder: 'ASC', key: 'ASC' } });
  }

  async saveFeature(actorUserId: string, input: FeatureInput, creating: boolean) {
    const repo = this.dataSource.getRepository(FeatureEntity);
    const existing = await repo.findOne({ where: { key: input.key } });
    if (creating && existing) throw new ConflictException('A feature with this key already exists');
    if (!creating && !existing) throw new NotFoundException('Feature not found');
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(input.key)) throw new BadRequestException('Key: lower-case words joined by dots, e.g. voucher.bulk_generation');
    const row = existing ?? repo.create({ key: input.key });
    Object.assign(row, Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)));
    const saved = await this.dataSource.transaction(async (m) => {
      const r = await m.save(FeatureEntity, row);
      await this.event(m, { tenantId: null, featureKey: input.key, action: creating ? 'feature.created' : 'feature.changed', actorUserId, detail: { ...input } });
      return r;
    });
    this.forget();
    return saved;
  }

  async planFeatures(planId: string) {
    const plan = await this.dataSource.getRepository(PlanEntity).findOne({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Plan not found');
    const rows = await this.dataSource.getRepository(PlanFeatureEntity).find({ where: { planId } });
    return { plan: { id: plan.id, code: plan.code, name: plan.name }, features: rows.map((r) => ({ key: r.featureKey, limits: r.limits })) };
  }

  /** Replaces a plan's feature list. Restaurants on the plan see the change within 30 seconds. */
  async setPlanFeatures(actorUserId: string, planId: string, features: { key: string; limits?: FeatureLimits }[]) {
    const plan = await this.dataSource.getRepository(PlanEntity).findOne({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Plan not found');
    const keys = features.map((f) => f.key);
    if (new Set(keys).size !== keys.length) throw new BadRequestException('A feature is listed twice');
    const known = await this.dataSource.getRepository(FeatureEntity).find({ where: { key: In(keys.length ? keys : ['-']) } });
    const missing = keys.filter((k) => !known.some((f) => f.key === k));
    if (missing.length) throw new BadRequestException(`Unknown features: ${missing.join(', ')}`);
    await this.dataSource.transaction(async (m) => {
      const before = await m.find(PlanFeatureEntity, { where: { planId } });
      await m.delete(PlanFeatureEntity, { planId });
      for (const f of features) await m.save(PlanFeatureEntity, m.create(PlanFeatureEntity, { planId, featureKey: f.key, limits: cleanLimits(f.limits) }));
      await this.event(m, { tenantId: null, planId, featureKey: null, action: 'plan.features_changed', actorUserId, detail: { before: before.map((b) => ({ key: b.featureKey, limits: b.limits })), after: features } });
    });
    this.forget();
    return this.planFeatures(planId);
  }

  listRequests(status?: FeatureRequestStatus) {
    return this.dataSource
      .getRepository(FeatureRequestEntity)
      .createQueryBuilder('r')
      .leftJoin(TenantEntity, 't', 't.id = r."tenantId"')
      .leftJoin(FeatureEntity, 'f', 'f.key = r."featureKey"')
      .select(['r.id AS id', 'r."tenantId" AS "tenantId"', 't.name AS "tenantName"', 'r."featureKey" AS "featureKey"', 'f.name AS "featureName"', 'r.status AS status', 'r.note AS note', 'r."createdAt" AS "createdAt"', 'r."decidedAt" AS "decidedAt"', 'r."decisionNote" AS "decisionNote"'])
      .where(status ? 'r.status = :status' : '1=1', { status })
      .orderBy('r."createdAt"', 'DESC')
      .limit(500)
      .getRawMany();
  }

  /** Approves a request and, unless told otherwise, switches the add-on on (as a trial if asked). */
  async decideRequest(actorUserId: string, requestId: string, approve: boolean, opts: { activate?: boolean; trialDays?: number; priceMinor?: number | null; limits?: FeatureLimits; note?: string | null } = {}) {
    const result = await this.dataSource.transaction(async (m) => {
      const row = await m.findOne(FeatureRequestEntity, { where: { id: requestId }, lock: { mode: 'pessimistic_write' } });
      if (!row) throw new NotFoundException('Request not found');
      if (row.status !== FeatureRequestStatus.PENDING) throw new ConflictException('This request has already been answered');
      Object.assign(row, { status: approve ? FeatureRequestStatus.APPROVED : FeatureRequestStatus.REJECTED, decidedBy: actorUserId, decidedAt: new Date(), decisionNote: opts.note?.trim() || null });
      await m.save(row);
      const change: TenantFeatureChange = approve
        ? opts.activate === false
          ? { status: TenantFeatureStatus.APPROVED, priceMinor: opts.priceMinor, limits: opts.limits, note: opts.note }
          : { status: TenantFeatureStatus.ACTIVE, trialDays: opts.trialDays, priceMinor: opts.priceMinor, limits: opts.limits, note: opts.note }
        : { status: TenantFeatureStatus.REJECTED, note: opts.note };
      await this.applyChange(m, actorUserId, row.tenantId, row.featureKey, change, { requestId });
      return row;
    });
    this.forget(result.tenantId);
    return { id: result.id, status: result.status };
  }

  async tenantFeatures(tenantId: string) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Restaurant not found');
    const [offers, rows, history] = await Promise.all([
      this.offers(tenantId),
      this.dataSource.getRepository(TenantFeatureEntity).find({ where: { tenantId } }),
      this.dataSource.getRepository(EntitlementEventEntity).find({ where: { tenantId }, order: { createdAt: 'DESC' }, take: 100 }),
    ]);
    return { offers, addons: rows, history };
  }

  /** Platform: switch a restaurant's add-on on, off, into trial, or give it free. */
  async changeTenantFeature(actorUserId: string, tenantId: string, key: string, change: TenantFeatureChange) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Restaurant not found');
    const row = await this.dataSource.transaction((m) => this.applyChange(m, actorUserId, tenantId, key, change, {}));
    this.forget(tenantId);
    return row;
  }

  /** Daily: ACTIVE add-ons and trials whose end has passed become EXPIRED. */
  async expireDue(now = new Date()): Promise<number> {
    const due = await this.dataSource.getRepository(TenantFeatureEntity).find({ where: { status: TenantFeatureStatus.ACTIVE, endsAt: LessThanOrEqual(now) } });
    for (const tf of due) {
      await this.dataSource.transaction(async (m) => {
        await m.update(TenantFeatureEntity, { id: tf.id, status: TenantFeatureStatus.ACTIVE }, { status: TenantFeatureStatus.EXPIRED });
        await this.event(m, { tenantId: tf.tenantId, featureKey: tf.featureKey, action: 'addon.expired', actorUserId: null, detail: { endsAt: tf.endsAt?.toISOString() ?? null, source: tf.source } });
      });
      this.forget(tf.tenantId);
    }
    return due.length;
  }

  /** Feature usage this month across restaurants, for Platform > Feature usage. */
  async usageOverview(period?: string) {
    const p = period && /^\d{4}-\d{2}$/.test(period) ? period : usagePeriod(new Date());
    const usage = await this.dataSource.query(
      `SELECT u."tenantId", t.name AS "tenantName", u."featureKey", u.metric, u.amount::bigint AS amount
         FROM feature_usage u JOIN tenant t ON t.id = u."tenantId" WHERE u.period = $1 ORDER BY u."featureKey", u.amount DESC`,
      [p],
    );
    const addons = await this.dataSource.query(
      `SELECT "featureKey", status, count(*)::int AS restaurants FROM tenant_feature GROUP BY 1, 2 ORDER BY 1, 2`,
    );
    return { period: p, usage: (usage as { amount: string }[]).map((r) => ({ ...r, amount: Number(r.amount) })), addons };
  }

  /* --------------------------------- internals --------------------------------- */

  private async applyChange(m: EntityManager, actorUserId: string, tenantId: string, key: string, change: TenantFeatureChange, extra: Record<string, unknown>) {
    const feature = await m.findOne(FeatureEntity, { where: { key } });
    if (!feature) throw new NotFoundException('Feature not found');
    let tf = await m.findOne(TenantFeatureEntity, { where: { tenantId, featureKey: key }, lock: { mode: 'pessimistic_write' } });
    const from = tf?.status ?? null;
    if (tf && from !== change.status && !ALLOWED_TRANSITIONS[from!]?.includes(change.status)) {
      throw new ConflictException(`Cannot change ${feature.name} from ${from} to ${change.status}`);
    }
    if (!tf) tf = m.create(TenantFeatureEntity, { tenantId, featureKey: key, status: change.status, source: TenantFeatureSource.ADDON, limits: {} });
    tf.status = change.status;
    if (change.status === TenantFeatureStatus.ACTIVE) {
      if (change.trialDays && change.trialDays > 0) {
        tf.source = TenantFeatureSource.TRIAL;
        tf.endsAt = new Date(Date.now() + change.trialDays * 86_400_000);
      } else {
        tf.source = change.source ?? (tf.source === TenantFeatureSource.TRIAL ? TenantFeatureSource.ADDON : tf.source);
        tf.endsAt = change.endsAt === undefined ? (tf.source === TenantFeatureSource.TRIAL ? tf.endsAt : null) : change.endsAt ? new Date(change.endsAt) : null;
      }
      if (tf.endsAt && tf.endsAt.getTime() <= Date.now()) throw new BadRequestException('The end date must be in the future');
      if (from !== TenantFeatureStatus.ACTIVE) tf.startsAt = new Date();
    }
    if (change.priceMinor !== undefined) tf.priceMinor = change.priceMinor;
    if (change.limits !== undefined) tf.limits = cleanLimits(change.limits);
    if (change.note !== undefined) tf.note = change.note?.trim() || null;
    const saved = await m.save(TenantFeatureEntity, tf);
    await this.event(m, {
      tenantId,
      featureKey: key,
      action: `addon.${change.status.toLowerCase()}`,
      actorUserId,
      detail: { from, to: change.status, source: saved.source, endsAt: saved.endsAt?.toISOString() ?? null, priceMinor: saved.priceMinor, limits: saved.limits, note: saved.note, ...extra },
    });
    return saved;
  }

  private async event(m: EntityManager, e: { tenantId: string | null; featureKey: string | null; planId?: string | null; action: string; actorUserId: string | null; detail: Record<string, unknown> }) {
    await m.save(EntitlementEventEntity, m.create(EntitlementEventEntity, { tenantId: e.tenantId, featureKey: e.featureKey, planId: e.planId ?? null, action: e.action, actorUserId: e.actorUserId, detail: e.detail }));
  }
}

/** Keeps only whole numbers of 0 or more, or null (no limit). */
function cleanLimits(limits: FeatureLimits | undefined): FeatureLimits {
  const out: FeatureLimits = {};
  for (const [k, v] of Object.entries(limits ?? {})) {
    if (!/^[a-zA-Z][a-zA-Z0-9]{0,39}$/.test(k)) throw new BadRequestException(`Bad limit name: ${k}`);
    if (v === null) out[k] = null;
    else if (Number.isInteger(v) && v >= 0) out[k] = v;
    else throw new BadRequestException(`Limit ${k} must be a whole number of 0 or more, or empty for no limit`);
  }
  return out;
}


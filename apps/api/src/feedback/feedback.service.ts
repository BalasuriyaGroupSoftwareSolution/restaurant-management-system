import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, DataSource } from 'typeorm';
import { FeatureKey, TenantStatus } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { StaffMemberEntity } from '../tenancy/entities/staff-member.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { localToInstant } from '../reservations/zoned-time.js';
import { FeedbackEntity, type FeedbackStatus, type FeedbackTopic } from './feedback.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const clean = (v: string | null | undefined, max: number) => {
  const t = v?.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};

export interface FeedbackInput {
  rating: number;
  topic?: FeedbackTopic | null;
  comment?: string | null;
  guestName?: string | null;
  guestPhone?: string | null;
  mayContact?: boolean;
  receiptNo?: string | null;
}

/** Guest feedback and complaints (Phase 6). */
@Injectable()
export class FeedbackService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  private async place(slug: string, branchCode: string) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOne({ where: { slug } });
    const branch = tenant ? await this.dataSource.getRepository(BranchEntity).findOne({ where: { tenantId: tenant.id, code: branchCode.toUpperCase() } }) : null;
    if (!tenant || !branch || tenant.status === TenantStatus.SUSPENDED || !(await this.entitlements.has(tenant.id, FeatureKey.FEEDBACK))) throw new NotFoundException('Feedback is not open for this restaurant');
    return { tenant, branch };
  }

  async publicInfo(slug: string, branchCode: string) {
    const { tenant, branch } = await this.place(slug, branchCode);
    return { restaurant: tenant.name, branch: branch.name };
  }

  async publicSubmit(slug: string, branchCode: string, input: FeedbackInput) {
    const { tenant, branch } = await this.place(slug, branchCode);
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) throw new BadRequestException('Choose 1 to 5 stars');
    const phone = clean(input.guestPhone, 30);
    if (input.mayContact && !phone) throw new BadRequestException('Leave a phone number so we can call you back');
    const receiptNo = clean(input.receiptNo, 32);
    if (receiptNo && (await this.dataSource.getRepository(FeedbackEntity).exists({ where: { tenantId: tenant.id, branchId: branch.id, receiptNo } }))) {
      throw new ConflictException('Thank you, we already have your feedback for this receipt');
    }
    await this.dataSource.getRepository(FeedbackEntity).save(
      this.dataSource.getRepository(FeedbackEntity).create({
        tenantId: tenant.id,
        branchId: branch.id,
        rating: input.rating,
        topic: input.topic ?? null,
        comment: clean(input.comment, 1000),
        guestName: clean(input.guestName, 120),
        guestPhone: phone,
        mayContact: !!input.mayContact && !!phone,
        receiptNo,
        status: 'NEW',
        followUp: null,
        resolvedBy: null,
        resolvedAt: null,
      }),
    );
    return { ok: true };
  }

  /** Feedback for a branch between two local dates, newest first, with the summary. */
  async list(ctx: TenantContext, branchId: string, from?: string, to?: string, status?: string) {
    assertBranchAccess(ctx, branchId);
    const branch = await this.dataSource.getRepository(BranchEntity).findOne({ where: { tenantId: ctx.tenantId, id: branchId } });
    if (!branch) throw new NotFoundException('Branch not found');
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const tz = branch.timeZone ?? tenant.timeZone;
    if (!from || !to || !DATE.test(from) || !DATE.test(to) || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    const rows = await this.dataSource.getRepository(FeedbackEntity).find({
      where: { tenantId: ctx.tenantId, branchId, createdAt: Between(localToInstant(from, '00:00', tz), new Date(localToInstant(addDays(to, 1), '00:00', tz).getTime() - 1)) },
      order: { createdAt: 'DESC' },
      take: 1000,
    });
    const staff = await this.dataSource.getRepository(StaffMemberEntity).findBy({ tenantId: ctx.tenantId });
    const name = new Map(staff.map((s) => [s.id, s.displayName]));
    const byRating = [1, 2, 3, 4, 5].map((r) => ({ rating: r, count: rows.filter((x) => x.rating === r).length }));
    const topics = new Map<string, { topic: string; count: number; ratingSum: number }>();
    for (const r of rows) {
      const k = r.topic ?? 'OTHER';
      const t = topics.get(k) ?? { topic: k, count: 0, ratingSum: 0 };
      t.count++;
      t.ratingSum += r.rating;
      topics.set(k, t);
    }
    const list = status && ['NEW', 'IN_PROGRESS', 'RESOLVED'].includes(status) ? rows.filter((r) => r.status === status) : rows;
    return {
      from,
      to,
      /** The guest form on the website; add ?r=<receipt number> for a receipt QR code. */
      formPath: `feedback/${tenant.slug}/${branch.code.toLowerCase()}`,
      count: rows.length,
      averageRating: rows.length ? Math.round((rows.reduce((s, r) => s + r.rating, 0) / rows.length) * 10) / 10 : null,
      /** Low ratings (1 or 2) not yet resolved. */
      openComplaints: rows.filter((r) => r.rating <= 2 && r.status !== 'RESOLVED').length,
      byRating,
      byTopic: [...topics.values()].map((t) => ({ topic: t.topic, count: t.count, averageRating: Math.round((t.ratingSum / t.count) * 10) / 10 })).sort((a, b) => b.count - a.count),
      items: list.map((r) => ({
        id: r.id,
        rating: r.rating,
        topic: r.topic,
        comment: r.comment,
        guestName: r.guestName,
        guestPhone: r.mayContact ? r.guestPhone : null,
        mayContact: r.mayContact,
        receiptNo: r.receiptNo,
        status: r.status,
        followUp: r.followUp,
        resolvedBy: r.resolvedBy ? (name.get(r.resolvedBy) ?? 'Manager') : null,
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /** Mark feedback as being looked at or resolved, with what was done. A resolved one needs a note. */
  async update(ctx: TenantContext, id: string, status: FeedbackStatus, followUp?: string | null) {
    const note = clean(followUp, 500);
    if (status === 'RESOLVED' && !note) throw new BadRequestException('Say what was done, for example: called the guest and refunded the drink');
    return this.dataSource.transaction(async (m) => {
      const f = await m.findOne(FeedbackEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!f) throw new NotFoundException('Feedback not found');
      assertBranchAccess(ctx, f.branchId);
      const before = f.status;
      f.status = status;
      if (note) f.followUp = note;
      f.resolvedBy = status === 'RESOLVED' ? (ctx.staffMemberId ?? null) : null;
      f.resolvedAt = status === 'RESOLVED' ? new Date() : null;
      await m.save(f);
      await this.audit.record(ctx, { action: 'feedback.update', entityType: 'feedback', entityId: f.id, detail: { before, status, followUp: note } }, m);
      return { ok: true };
    });
  }
}

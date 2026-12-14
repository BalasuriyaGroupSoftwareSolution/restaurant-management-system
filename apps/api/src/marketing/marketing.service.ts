import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { FeatureKey } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { EmailService } from '../email/email.service.js';
import { AUTOMATION_KINDS, CampaignAutomationEntity, CampaignEntity, CampaignMessageEntity, type AutomationKind, type CampaignChannel } from './marketing.entities.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { localDateOf } from '../reservations/zoned-time.js';

/** Most customers one campaign goes to. */
export const MAX_RECIPIENTS = 5000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FEATURE_OF: Record<CampaignChannel, string> = { EMAIL: FeatureKey.MARKETING_BASIC, SMS: FeatureKey.MARKETING_SMS, WHATSAPP: FeatureKey.MARKETING_WHATSAPP };

export interface CampaignInput {
  name: string;
  channel: CampaignChannel;
  segmentKey?: string | null;
  subject?: string | null;
  body: string;
}

const escapeHtml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';
export function personalise(body: string, name: string): string {
  return body.replace(/\{name\}/g, firstName(name) || 'there');
}

/**
 * Marketing campaigns (Phase 7). Only customers who agreed to offers are
 * ever counted or sent to; every email carries an unsubscribe link that
 * takes the agreement back. Email goes through the server's mail queue.
 * SMS and WhatsApp need a provider account: until one is connected they
 * can be drafted but not sent.
 */
@Injectable()
export class MarketingService {
  private readonly logger = new Logger(MarketingService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly config: ConfigService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private email(): EmailService | null {
    try {
      return this.moduleRef.get(EmailService, { strict: false });
    } catch {
      return null;
    }
  }

  private async needChannel(tenantId: string, channel: CampaignChannel) {
    if (!(await this.entitlements.has(tenantId, FEATURE_OF[channel]))) throw new ForbiddenException(`${channel === 'EMAIL' ? 'Email' : channel === 'SMS' ? 'SMS' : 'WhatsApp'} campaigns are not part of this restaurant's plan`);
  }

  private async needAny(tenantId: string) {
    for (const f of Object.values(FEATURE_OF)) if (await this.entitlements.has(tenantId, f)) return;
    throw new ForbiddenException('Marketing campaigns are not part of this restaurant\'s plan');
  }

  private check(input: CampaignInput) {
    if (!input.name.trim()) throw new BadRequestException('Give the campaign a name');
    if (!input.body.trim()) throw new BadRequestException('Write the message');
    if (input.channel === 'EMAIL' && !input.subject?.trim()) throw new BadRequestException('An email needs a subject');
    if (input.channel !== 'EMAIL' && input.body.length > 640) throw new BadRequestException('Keep text messages to 640 characters');
  }

  /** Customers who agreed and can be reached on the channel, optionally only one group. */
  private async audience(tenantId: string, channel: CampaignChannel, segmentKey: string | null) {
    const rows: { id: string; name: string; email: string | null; phone: string }[] = await this.dataSource.query(
      `SELECT c.id, c.name, c.email, c.phone FROM customer c
         ${segmentKey ? `JOIN customer_stats s ON s."customerId" = c.id AND s."tenantId" = c."tenantId" AND $2 = ANY(s.segments)` : ''}
        WHERE c."tenantId" = $1 AND c.status = 'ACTIVE' AND c."erasedAt" IS NULL AND c."marketingConsent" = true
        ORDER BY c.id`,
      segmentKey ? [tenantId, segmentKey] : [tenantId],
    );
    const reachable = rows.filter((r) => (channel === 'EMAIL' ? !!r.email && EMAIL.test(r.email) : !!r.phone));
    return { agreed: rows.length, reachable };
  }

  async preview(ctx: TenantContext, channel: CampaignChannel, segmentKey: string | null) {
    await this.needChannel(ctx.tenantId, channel);
    const a = await this.audience(ctx.tenantId, channel, segmentKey || null);
    return { agreed: a.agreed, reachable: a.reachable.length, withoutAddress: a.agreed - a.reachable.length, limit: MAX_RECIPIENTS };
  }

  private view(c: CampaignEntity) {
    return { id: c.id, name: c.name, channel: c.channel, segmentKey: c.segmentKey, subject: c.subject, body: c.body, status: c.status, sentAt: c.sentAt?.toISOString() ?? null, recipientCount: c.recipientCount, failedCount: c.failedCount, createdAt: c.createdAt.toISOString(), scheduledAt: c.scheduledAt?.toISOString() ?? null, automatic: !!c.automationId };
  }

  async list(ctx: TenantContext) {
    await this.needAny(ctx.tenantId);
    const rows = await this.dataSource.getRepository(CampaignEntity).find({ where: { tenantId: ctx.tenantId }, order: { createdAt: 'DESC' }, take: 200 });
    const unsub: { campaignId: string; n: string }[] = rows.length
      ? await this.dataSource.query(`SELECT "campaignId", count(*) AS n FROM campaign_message WHERE "tenantId" = $1 AND "unsubscribedAt" IS NOT NULL GROUP BY "campaignId"`, [ctx.tenantId])
      : [];
    const u = new Map(unsub.map((r) => [r.campaignId, Number(r.n)]));
    return rows.map((c) => ({ ...this.view(c), unsubscribed: u.get(c.id) ?? 0 }));
  }

  async save(ctx: TenantContext, id: string | null, input: CampaignInput) {
    this.check(input);
    await this.needChannel(ctx.tenantId, input.channel);
    return this.dataSource.transaction(async (m) => {
      let c: CampaignEntity;
      if (id) {
        const found = await m.findOne(CampaignEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
        if (!found) throw new NotFoundException('Campaign not found');
        if (found.status !== 'DRAFT') throw new ConflictException('A sent or cancelled campaign cannot be changed');
        Object.assign(found, { name: input.name.trim(), channel: input.channel, segmentKey: input.segmentKey || null, subject: input.subject?.trim() || null, body: input.body });
        c = await m.save(found);
      } else {
        c = await m.save(
          m.create(CampaignEntity, { tenantId: ctx.tenantId, name: input.name.trim(), channel: input.channel, segmentKey: input.segmentKey || null, subject: input.subject?.trim() || null, body: input.body, status: 'DRAFT', createdBy: ctx.staffMemberId ?? null, sentBy: null, sentAt: null, recipientCount: 0, failedCount: 0 }),
        );
      }
      await this.audit.record(ctx, { action: id ? 'campaign.update' : 'campaign.create', entityType: 'campaign', entityId: c.id, detail: { name: c.name, channel: c.channel } }, m);
      return this.view(c);
    });
  }

  async cancel(ctx: TenantContext, id: string) {
    return this.dataSource.transaction(async (m) => {
      const c = await m.findOne(CampaignEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!c) throw new NotFoundException('Campaign not found');
      if (c.status !== 'DRAFT' && c.status !== 'SCHEDULED') throw new ConflictException('Only a draft or a scheduled campaign can be cancelled');
      c.status = 'CANCELLED';
      await m.save(c);
      await this.audit.record(ctx, { action: 'campaign.cancel', entityType: 'campaign', entityId: c.id, detail: {} }, m);
      return this.view(c);
    });
  }

  /**
   * Sends a draft now or at a later time. The campaign is queued and goes
   * out in the background (the scheduler picks up anything due every few
   * minutes); consent is checked again at that moment. Cannot be undone
   * once it is sending; a scheduled one can still be cancelled.
   */
  async send(ctx: TenantContext, id: string, at?: string | null) {
    const c = await this.dataSource.getRepository(CampaignEntity).findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!c) throw new NotFoundException('Campaign not found');
    if (c.status !== 'DRAFT') throw new ConflictException('This campaign was already sent, scheduled or cancelled');
    await this.needChannel(ctx.tenantId, c.channel);
    if (c.channel !== 'EMAIL') throw new ConflictException(`No ${c.channel === 'SMS' ? 'SMS' : 'WhatsApp'} provider is connected yet. The campaign is saved as a draft and can be sent once one is set up.`);
    this.mailSetup();
    let when = new Date();
    if (at) {
      when = new Date(at);
      if (Number.isNaN(when.getTime())) throw new BadRequestException('at must be a date and time');
      if (when.getTime() > Date.now() + 90 * 86_400_000) throw new BadRequestException('Schedule at most 90 days ahead');
      if (when.getTime() < Date.now()) when = new Date();
    }
    const { reachable } = await this.audience(ctx.tenantId, c.channel, c.segmentKey);
    if (!reachable.length) throw new ConflictException('Nobody in this audience agreed to offers and has an email address');
    if (reachable.length > MAX_RECIPIENTS) throw new ConflictException(`This audience has ${reachable.length} people; send to at most ${MAX_RECIPIENTS} at once (choose a customer group)`);

    // Claim the draft, so two clicks cannot queue it twice.
    const claimed = await this.dataSource
      .createQueryBuilder()
      .update(CampaignEntity)
      .set({ status: 'SCHEDULED', scheduledAt: when, sentBy: ctx.staffMemberId ?? null, recipientCount: reachable.length })
      .where('"tenantId" = :t AND id = :id AND status = :s', { t: ctx.tenantId, id, s: 'DRAFT' })
      .execute();
    if (!claimed.affected) throw new ConflictException('This campaign was already sent or scheduled');
    await this.audit.record(ctx, { action: at ? 'campaign.schedule' : 'campaign.send', entityType: 'campaign', entityId: c.id, detail: { at: when.toISOString(), audience: reachable.length } });
    // Start now in the background if it is due; the scheduler is the safety net.
    if (when.getTime() <= Date.now() + 1000) void this.dispatchDue().catch((e: unknown) => this.logger.warn(`Campaign dispatch failed: ${(e as Error).message}`));
    return this.view({ ...c, status: 'SCHEDULED', scheduledAt: when, recipientCount: reachable.length } as CampaignEntity);
  }

  private mailSetup() {
    const mailer = this.email();
    if (!mailer) throw new ConflictException('Email is not set up on this server');
    const site = (this.config.get<string>('WEBSITE_URL') ?? '').replace(/\/$/, '');
    if (!site) throw new ConflictException('WEBSITE_URL is not set on the server, so emails cannot carry an unsubscribe link');
    return { mailer, site };
  }

  // ---------- background sending ----------

  private inflight: Promise<unknown> = Promise.resolve();

  /**
   * Sends every campaign that is due and runs the day's automations. Runs
   * one at a time in this process; across servers a campaign is claimed
   * with a row lock, and a send that stopped half way is picked up again
   * without writing to anyone twice.
   */
  dispatchDue(now = new Date()): Promise<{ campaigns: number; automations: number }> {
    const run = this.inflight.then(() => this.runDue(now));
    this.inflight = run.catch(() => undefined);
    return run;
  }

  private async runDue(now: Date) {
    const ids: { id: string }[] = await this.dataSource.query(
      `UPDATE campaign SET status = 'SENDING', "updatedAt" = now()
        WHERE id IN (SELECT id FROM campaign
                      WHERE (status = 'SCHEDULED' AND "scheduledAt" <= $1) OR (status = 'SENDING' AND "updatedAt" < now() - interval '15 minutes')
                      ORDER BY "scheduledAt" LIMIT 20 FOR UPDATE SKIP LOCKED)
        RETURNING id`,
      [now],
    ).then((r: [{ id: string }[], number] | { id: string }[]) => (Array.isArray(r[0]) ? (r[0] as { id: string }[]) : (r as { id: string }[])));
    for (const { id } of ids) {
      const c = await this.dataSource.getRepository(CampaignEntity).findOneByOrFail({ id });
      const { reachable } = await this.audience(c.tenantId, c.channel, c.segmentKey);
      await this.deliver(c, reachable.slice(0, MAX_RECIPIENTS));
    }
    const automations = await this.runAutomations(now);
    return { campaigns: ids.length, automations };
  }

  /** Writes to each person once (a message row per customer), then marks the campaign sent. */
  private async deliver(c: CampaignEntity, people: { id: string; name: string; email: string | null }[]) {
    let mail: { mailer: EmailService; site: string };
    try {
      mail = this.mailSetup();
    } catch (e) {
      this.logger.warn(`Campaign ${c.id} waits: ${(e as Error).message}`);
      await this.dataSource.getRepository(CampaignEntity).update({ id: c.id }, { status: 'SCHEDULED', scheduledAt: new Date(Date.now() + 15 * 60_000) });
      return;
    }
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: c.tenantId });
    const repo = this.dataSource.getRepository(CampaignMessageEntity);
    const done = new Set((await repo.find({ where: { tenantId: c.tenantId, campaignId: c.id }, select: { customerId: true } })).map((m) => m.customerId));
    for (const r of people) {
      if (done.has(r.id) || !r.email) continue;
      const token = randomBytes(24).toString('base64url');
      const text = personalise(c.body, r.name);
      const link = `${mail.site}/unsubscribe#t=${token}`;
      let error: string | null = null;
      try {
        await mail.mailer.send({
          recipients: [r.email],
          subject: c.subject ?? c.name,
          text: `${text}\n\n--\n${tenant.name}\nYou get this because you agreed to hear about offers. Stop these emails: ${link}`,
          html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${escapeHtml(text).replace(/\n/g, '<br>')}</div><hr style="border:0;border-top:1px solid #ddd;margin:24px 0 12px"><p style="font-family:Arial,sans-serif;font-size:12px;color:#666">${escapeHtml(tenant.name)}. You get this because you agreed to hear about offers. <a href="${link}">Stop these emails</a>.</p>`,
        });
      } catch (e) {
        error = (e as Error).message.slice(0, 300);
        this.logger.warn(`Campaign ${c.id}: email to customer ${r.id} failed: ${error}`);
      }
      await repo.save(repo.create({ tenantId: c.tenantId, campaignId: c.id, customerId: r.id, address: r.email, status: error ? 'FAILED' : 'SENT', error, token, unsubscribedAt: null }));
      // Keep the claim fresh on long sends.
      await this.dataSource.getRepository(CampaignEntity).update({ id: c.id }, { updatedAt: new Date() });
    }
    const [counts] = (await this.dataSource.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'FAILED')::int AS failed FROM campaign_message WHERE "tenantId" = $1 AND "campaignId" = $2`, [c.tenantId, c.id])) as { total: number; failed: number }[];
    await this.dataSource.getRepository(CampaignEntity).update({ id: c.id }, { status: 'SENT', sentAt: new Date(), recipientCount: counts!.total, failedCount: counts!.failed });
  }

  // ---------- automations: birthdays and win-back ----------

  private async needAutomation(tenantId: string) {
    await this.needChannel(tenantId, 'EMAIL');
    if (!(await this.entitlements.has(tenantId, FeatureKey.CRM_ADVANCED))) throw new ForbiddenException('Automatic campaigns need advanced CRM (customer groups and visits)');
  }

  async automations(ctx: TenantContext) {
    await this.needAutomation(ctx.tenantId);
    const rows = await this.dataSource.getRepository(CampaignAutomationEntity).findBy({ tenantId: ctx.tenantId });
    const sent: { automationId: string; n: string; last: Date | null }[] = await this.dataSource.query(
      `SELECT c."automationId", count(m.id) AS n, max(c."sentAt") AS last FROM campaign c LEFT JOIN campaign_message m ON m."campaignId" = c.id AND m.status = 'SENT'
        WHERE c."tenantId" = $1 AND c."automationId" IS NOT NULL GROUP BY c."automationId"`,
      [ctx.tenantId],
    );
    const s = new Map(sent.map((r) => [r.automationId, r]));
    const defaults: Record<AutomationKind, { subject: string; body: string }> = {
      BIRTHDAY: { subject: 'Happy birthday from us', body: 'Happy birthday {name}! Come and celebrate with us this week.' },
      WIN_BACK: { subject: 'We miss you', body: 'Hello {name}, it has been a while. We would love to see you again.' },
    };
    return AUTOMATION_KINDS.map((kind) => {
      const r = rows.find((x) => x.kind === kind);
      const stats = r ? s.get(r.id) : undefined;
      return { kind, active: r?.active ?? false, subject: r?.subject ?? defaults[kind].subject, body: r?.body ?? defaults[kind].body, inactiveDays: r?.inactiveDays ?? 60, lastRunOn: r?.lastRunOn ?? null, sent: Number(stats?.n ?? 0), lastSentAt: stats?.last ? new Date(stats.last).toISOString() : null };
    });
  }

  async saveAutomation(ctx: TenantContext, kind: AutomationKind, input: { active: boolean; subject: string; body: string; inactiveDays?: number }) {
    if (!AUTOMATION_KINDS.includes(kind)) throw new NotFoundException('Unknown automation');
    await this.needAutomation(ctx.tenantId);
    if (!input.subject.trim() || !input.body.trim()) throw new BadRequestException('Write a subject and a message');
    const days = Math.trunc(input.inactiveDays ?? 60);
    if (days < 14 || days > 365) throw new BadRequestException('Win-back after 14 to 365 days');
    await this.dataSource.transaction(async (m) => {
      await m.query(
        `INSERT INTO campaign_automation (id, "tenantId", kind, active, subject, body, "inactiveDays", "updatedBy") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT ("tenantId", kind) DO UPDATE SET active = $4, subject = $5, body = $6, "inactiveDays" = $7, "updatedBy" = $8, "updatedAt" = now()`,
        [generateShortId(), ctx.tenantId, kind, input.active, input.subject.trim().slice(0, 150), input.body.slice(0, 4000), days, ctx.userId],
      );
      await this.audit.record(ctx, { action: 'campaign.automation', entityType: 'campaign_automation', entityId: kind, detail: { active: input.active, inactiveDays: days } }, m);
    });
    return (await this.automations(ctx)).find((a) => a.kind === kind);
  }

  /** Once a day per restaurant, from 09:00 its time: today's birthdays and regulars gone quiet. */
  private async runAutomations(now: Date): Promise<number> {
    const due = await this.dataSource.getRepository(CampaignAutomationEntity).findBy({ active: true });
    let ran = 0;
    for (const a of due) {
      const tenant = await this.dataSource.getRepository(TenantEntity).findOneBy({ id: a.tenantId });
      if (!tenant) continue;
      const today = localDateOf(now, tenant.timeZone);
      const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tenant.timeZone, hour: '2-digit', hour12: false }).format(now)) % 24;
      if (hour < 9 || a.lastRunOn === today) continue;
      if (!(await this.entitlements.has(a.tenantId, FeatureKey.MARKETING_BASIC)) || !(await this.entitlements.has(a.tenantId, FeatureKey.CRM_ADVANCED))) continue;
      const claimed = await this.dataSource.query(`UPDATE campaign_automation SET "lastRunOn" = $2 WHERE id = $1 AND ("lastRunOn" IS NULL OR "lastRunOn" < $2) RETURNING id`, [a.id, today]);
      const got = Array.isArray(claimed[0]) ? (claimed[0] as unknown[]).length : (claimed as unknown[]).length;
      if (!got) continue;
      const people = a.kind === 'BIRTHDAY' ? await this.birthdays(a, today) : await this.lapsed(a);
      ran += 1;
      if (!people.length) continue;
      const label = a.kind === 'BIRTHDAY' ? 'Birthdays' : 'Win-back';
      const c = await this.dataSource.getRepository(CampaignEntity).save(
        this.dataSource.getRepository(CampaignEntity).create({ tenantId: a.tenantId, name: `${label} ${today}`, channel: 'EMAIL', segmentKey: null, subject: a.subject, body: a.body, status: 'SENDING', createdBy: null, sentBy: null, sentAt: null, recipientCount: people.length, failedCount: 0, scheduledAt: now, automationId: a.id }),
      );
      await this.deliver(c, people.slice(0, MAX_RECIPIENTS));
    }
    return ran;
  }

  private readonly consented = `c.status = 'ACTIVE' AND c."erasedAt" IS NULL AND c."marketingConsent" = true AND c.email IS NOT NULL`;

  /** Today's birthdays (29 February counts on 28 February in other years), at most once a year each. */
  private async birthdays(a: CampaignAutomationEntity, today: string) {
    const md = today.slice(5);
    const y = Number(today.slice(0, 4));
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const days = md === '02-28' && !leap ? ['02-28', '02-29'] : [md];
    const rows: { id: string; name: string; email: string }[] = await this.dataSource.query(
      `SELECT c.id, c.name, c.email FROM customer c
        WHERE c."tenantId" = $1 AND ${this.consented} AND to_char(c."dateOfBirth", 'MM-DD') = ANY($2)
          AND NOT EXISTS (SELECT 1 FROM campaign_message m JOIN campaign k ON k.id = m."campaignId"
                           WHERE m."tenantId" = c."tenantId" AND m."customerId" = c.id AND k."automationId" = $3 AND m."createdAt" > now() - interval '300 days')
        ORDER BY c.id`,
      [a.tenantId, days, a.id],
    );
    return rows.filter((r) => EMAIL.test(r.email));
  }

  /** Regulars (2+ bills) with no purchase for inactiveDays (within a year), once per quiet spell. */
  private async lapsed(a: CampaignAutomationEntity) {
    const rows: { id: string; name: string; email: string }[] = await this.dataSource.query(
      `SELECT c.id, c.name, c.email FROM customer c JOIN customer_stats s ON s."customerId" = c.id AND s."tenantId" = c."tenantId"
        WHERE c."tenantId" = $1 AND ${this.consented} AND s.orders >= 2
          AND s."lastPurchaseAt" < now() - make_interval(days => $2) AND s."lastPurchaseAt" >= now() - interval '365 days'
          AND NOT EXISTS (SELECT 1 FROM campaign_message m JOIN campaign k ON k.id = m."campaignId"
                           WHERE m."tenantId" = c."tenantId" AND m."customerId" = c.id AND k."automationId" = $3 AND m."createdAt" > s."lastPurchaseAt")
        ORDER BY s."totalSpendMinor" DESC`,
      [a.tenantId, a.inactiveDays, a.id],
    );
    return rows.filter((r) => EMAIL.test(r.email));
  }

  // ---------- public unsubscribe ----------

  private async byToken(token: string) {
    const msg = token.length >= 20 && token.length <= 48 ? await this.dataSource.getRepository(CampaignMessageEntity).findOne({ where: { token } }) : null;
    if (!msg) throw new NotFoundException('This link is not valid');
    return msg;
  }

  async unsubscribeInfo(token: string) {
    const msg = await this.byToken(token);
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: msg.tenantId });
    const customer = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: msg.tenantId, id: msg.customerId } });
    return { restaurant: tenant.name, subscribed: !!customer?.marketingConsent && !msg.unsubscribedAt };
  }

  /** Takes the customer's agreement back. A POST, so link checkers that open links do not unsubscribe people. */
  async unsubscribe(token: string) {
    const msg = await this.byToken(token);
    await this.dataSource.transaction(async (m) => {
      await m.update(CustomerEntity, { tenantId: msg.tenantId, id: msg.customerId, marketingConsent: true }, { marketingConsent: false, consentChangedAt: new Date(), consentChangedBy: 'unsubscribe link' });
      if (!msg.unsubscribedAt) await m.update(CampaignMessageEntity, { id: msg.id }, { unsubscribedAt: new Date() });
    });
    return { ok: true };
  }
}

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
import { CampaignEntity, CampaignMessageEntity, type CampaignChannel } from './marketing.entities.js';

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
    return { id: c.id, name: c.name, channel: c.channel, segmentKey: c.segmentKey, subject: c.subject, body: c.body, status: c.status, sentAt: c.sentAt?.toISOString() ?? null, recipientCount: c.recipientCount, failedCount: c.failedCount, createdAt: c.createdAt.toISOString() };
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
      if (c.status !== 'DRAFT') throw new ConflictException('Only a draft can be cancelled');
      c.status = 'CANCELLED';
      await m.save(c);
      await this.audit.record(ctx, { action: 'campaign.cancel', entityType: 'campaign', entityId: c.id, detail: {} }, m);
      return this.view(c);
    });
  }

  /** Sends a draft now, to everyone in its audience. This cannot be undone. */
  async send(ctx: TenantContext, id: string) {
    const c = await this.dataSource.getRepository(CampaignEntity).findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!c) throw new NotFoundException('Campaign not found');
    if (c.status !== 'DRAFT') throw new ConflictException('This campaign was already sent or cancelled');
    await this.needChannel(ctx.tenantId, c.channel);
    if (c.channel !== 'EMAIL') throw new ConflictException(`No ${c.channel === 'SMS' ? 'SMS' : 'WhatsApp'} provider is connected yet. The campaign is saved as a draft and can be sent once one is set up.`);
    const mailer = this.email();
    if (!mailer) throw new ConflictException('Email is not set up on this server');
    const site = (this.config.get<string>('WEBSITE_URL') ?? '').replace(/\/$/, '');
    if (!site) throw new ConflictException('WEBSITE_URL is not set on the server, so emails cannot carry an unsubscribe link');
    const { reachable } = await this.audience(ctx.tenantId, c.channel, c.segmentKey);
    if (!reachable.length) throw new ConflictException('Nobody in this audience agreed to offers and has an email address');
    if (reachable.length > MAX_RECIPIENTS) throw new ConflictException(`This audience has ${reachable.length} people; send to at most ${MAX_RECIPIENTS} at once (choose a customer group)`);
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });

    // Claim the campaign first, so two clicks cannot send it twice.
    const claimed = await this.dataSource
      .createQueryBuilder()
      .update(CampaignEntity)
      .set({ status: 'SENT', sentAt: () => 'now()', sentBy: ctx.staffMemberId ?? null, recipientCount: reachable.length })
      .where('"tenantId" = :t AND id = :id AND status = :s', { t: ctx.tenantId, id, s: 'DRAFT' })
      .execute();
    if (!claimed.affected) throw new ConflictException('This campaign was already sent');

    let failed = 0;
    const repo = this.dataSource.getRepository(CampaignMessageEntity);
    for (const r of reachable) {
      const token = randomBytes(24).toString('base64url');
      const text = personalise(c.body, r.name);
      const link = `${site}/unsubscribe#t=${token}`;
      let error: string | null = null;
      try {
        await mailer.send({
          recipients: [r.email!],
          subject: c.subject ?? c.name,
          text: `${text}\n\n--\n${tenant.name}\nYou get this because you agreed to hear about offers. Stop these emails: ${link}`,
          html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">${escapeHtml(text).replace(/\n/g, '<br>')}</div><hr style="border:0;border-top:1px solid #ddd;margin:24px 0 12px"><p style="font-family:Arial,sans-serif;font-size:12px;color:#666">${escapeHtml(tenant.name)}. You get this because you agreed to hear about offers. <a href="${link}">Stop these emails</a>.</p>`,
        });
      } catch (e) {
        failed++;
        error = (e as Error).message.slice(0, 300);
        this.logger.warn(`Campaign ${c.id}: email to customer ${r.id} failed: ${error}`);
      }
      await repo.save(repo.create({ tenantId: ctx.tenantId, campaignId: c.id, customerId: r.id, address: r.email!, status: error ? 'FAILED' : 'SENT', error, token, unsubscribedAt: null }));
    }
    await this.dataSource.getRepository(CampaignEntity).update({ id: c.id }, { failedCount: failed });
    await this.audit.record(ctx, { action: 'campaign.send', entityType: 'campaign', entityId: c.id, detail: { recipients: reachable.length, failed } });
    return { ...this.view({ ...c, status: 'SENT', recipientCount: reachable.length, failedCount: failed, sentAt: new Date() } as CampaignEntity), sent: reachable.length - failed, failed };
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

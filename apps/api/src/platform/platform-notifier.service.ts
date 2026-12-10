import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { SubscriptionStatus } from '@dineflow/shared-types';
import { EmailService } from '../email/email.service.js';

const STATUS_TEXT: Record<SubscriptionStatus, string> = {
  TRIAL: 'on a free trial',
  ACTIVE: 'active',
  PAST_DUE: 'past due: payment is overdue',
  SUSPENDED: 'suspended',
  CANCELLED: 'cancelled',
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function day(at: Date | null): string {
  return at ? at.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' }) : '';
}

/**
 * Emails restaurant owners about their subscription. Email is best effort:
 * a failure is logged and never undoes the status change.
 */
@Injectable()
export class PlatformNotifier {
  private readonly logger = new Logger(PlatformNotifier.name);

  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  private email(): EmailService | null {
    try {
      return this.moduleRef.get(EmailService, { strict: false });
    } catch {
      return null; // e.g. in tests, where no email module is loaded
    }
  }

  private async ownerEmails(tenantId: string): Promise<{ name: string; emails: string[] }> {
    const rows: { name: string; email: string | null }[] = await this.dataSource.query(
      `SELECT t.name, u.email FROM tenant t
         LEFT JOIN staff_member m ON m."tenantId" = t.id AND m.role = 'OWNER' AND m.active
         LEFT JOIN "user" u ON u.id = m."userId"
        WHERE t.id = $1`,
      [tenantId],
    );
    return { name: rows[0]?.name ?? 'your restaurant', emails: rows.map((r) => r.email).filter((e): e is string => !!e) };
  }

  private async send(tenantId: string, subject: string, lines: string[]): Promise<boolean> {
    const email = this.email();
    if (!email) return false;
    const { name, emails } = await this.ownerEmails(tenantId);
    if (emails.length === 0) return false;
    const product = this.config.get<string>('PRODUCT_NAME') ?? 'DineFlow';
    const body = [`Hello,`, ...lines.map((l) => l.replace('{restaurant}', name)), `Thank you,`, `Balasuriya Group (${product})`];
    try {
      await email.send({
        recipients: emails,
        subject: `${product}: ${subject.replace('{restaurant}', name)}`,
        text: body.join('\n\n'),
        html: body.map((l) => `<p>${escapeHtml(l)}</p>`).join(''),
      });
      return true;
    } catch (error) {
      this.logger.warn(`Could not email the owner of ${tenantId}: ${(error as Error).message}`);
      return false;
    }
  }

  statusChanged(tenantId: string, to: SubscriptionStatus, graceEndsAt: Date | null): Promise<boolean> {
    const lines = [`The DineFlow subscription for {restaurant} is now ${STATUS_TEXT[to]}.`];
    if (to === SubscriptionStatus.PAST_DUE) {
      lines.push(
        `Everything keeps working until ${day(graceEndsAt)}. Please pay before then; the Billing page shows how.`,
        `After that date the back office is blocked and tills stop uploading. Tills keep selling and saving offline, and upload everything once you have paid.`,
      );
    }
    if (to === SubscriptionStatus.SUSPENDED) {
      lines.push(
        `The back office is blocked and tills no longer upload. Your tills keep selling and saving offline, and no data is deleted.`,
        `Once your payment is recorded, everything starts working again and the tills upload what they saved.`,
      );
    }
    return this.send(tenantId, `subscription for {restaurant} is ${to.toLowerCase().replace('_', ' ')}`, lines);
  }

  paymentDueSoon(tenantId: string, status: SubscriptionStatus, endsAt: Date): Promise<boolean> {
    const what = status === SubscriptionStatus.TRIAL ? 'free trial' : 'paid period';
    return this.send(tenantId, `payment due for {restaurant}`, [
      `The ${what} for {restaurant} ends on ${day(endsAt)}.`,
      `Please pay before then to keep using DineFlow without interruption. The Billing page in the back office shows your plan and how to pay.`,
    ]);
  }

  invoiceIssued(tenantId: string, invoiceNo: string, amountMinor: number, currencyCode: string, dueDate: string): Promise<boolean> {
    const formatted = `${currencyCode} ${(amountMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return this.send(tenantId, `subscription invoice ${invoiceNo} for {restaurant}`, [
      `Balasuriya Group issued subscription invoice ${invoiceNo} for {restaurant} in the amount of ${formatted}, due on ${dueDate}.`,
      `You can view and print the invoice, along with payment instructions, on the Billing page in the back office.`,
    ]);
  }

  paymentRecorded(tenantId: string, invoiceNo: string, amountMinor: number, currencyCode: string, periodEnd: Date): Promise<boolean> {
    const formatted = `${currencyCode} ${(amountMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return this.send(tenantId, `payment receipt ${invoiceNo} for {restaurant}`, [
      `Thank you. Balasuriya Group recorded your payment of ${formatted} (invoice ${invoiceNo}) for {restaurant}.`,
      `Your subscription is paid up to ${day(periodEnd)}. You can view and print your receipt on the Billing page.`,
    ]);
  }

  /** Best-effort operational alert to active SUPER platform admins (e.g., failed scheduled backup). */
  async alertSuperAdmins(subject: string, lines: string[]): Promise<boolean> {
    const email = this.email();
    if (!email) return false;
    const rows: { email: string | null }[] = await this.dataSource.query(
      `SELECT u.email FROM platform_admin a JOIN "user" u ON u.id = a."userId" WHERE a.active AND a.role = 'SUPER'`,
    );
    const recipients = rows.map((r) => r.email).filter((e): e is string => !!e);
    if (!recipients.length) return false;
    const product = this.config.get<string>('PRODUCT_NAME') ?? 'DineFlow';
    try {
      await email.send({
        recipients,
        subject: `${product} Platform Alert: ${subject}`,
        text: lines.join('\n\n'),
        html: lines.map((l) => `<p>${escapeHtml(l)}</p>`).join(''),
      });
      return true;
    } catch (error) {
      this.logger.warn(`Could not email platform admins: ${(error as Error).message}`);
      return false;
    }
  }
}

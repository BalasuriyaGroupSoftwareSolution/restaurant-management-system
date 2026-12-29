import { BadGatewayException, BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import { ENV_KEYS } from '../config/env.keys.js';
import {
  BillingPeriod,
  PayHereSubscriptionState,
  SubscriptionEventType,
  SubscriptionInvoiceStatus,
  SubscriptionPaymentMethod,
  SubscriptionPaymentStatus,
  SubscriptionStatus,
} from '@dineflow/shared-types';
import { randomBytes } from 'node:crypto';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { SubscriptionInvoiceEntity } from './entities/subscription-invoice.entity.js';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity.js';
import { addDays, paidPeriod, statusAfterPayment } from './lifecycle.js';
import { applyStatus, logEvent } from './subscription-writer.js';
import { readPlatformSettings } from './platform-settings.js';
import { payHereAmountMinor, payHereCheckoutHash, formatPayHereAmount, verifyPayHereNotificationHash } from './payhere.utils.js';
import type { PayHereCheckoutDto } from './payhere.dto.js';

interface PayHereNotification {
  merchant_id: string;
  order_id: string;
  payment_id: string;
  payhere_amount: string;
  payhere_currency: string;
  status_code: string;
  md5sig: string;
  subscription_id?: string;
  message_type?: string;
  item_rec_status?: string;
}

interface PayHereConfig {
  merchantId: string;
  merchantSecret: string;
  appId: string;
  appSecret: string;
  mode: 'sandbox' | 'live';
  returnUrl: string;
  cancelUrl: string;
  notifyUrl: string;
}

interface PayHereManagerConfig {
  appId: string;
  appSecret: string;
  mode: 'sandbox' | 'live';
}

interface PayHereNotificationConfig {
  merchantId: string;
  merchantSecret: string;
}

const PAYHERE_PAYMENT_PREFIX = 'PAYHERE:';
const PAYHERE_API_ORIGINS = {
  sandbox: 'https://sandbox.payhere.lk',
  live: 'https://www.payhere.lk',
} as const;

@Injectable()
export class PayHereService {
  private readonly logger = new Logger(PayHereService.name);
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  isConfigured(): boolean {
    const merchantId = this.config.get<string>(ENV_KEYS.PAYHERE_MERCHANT_ID)?.trim() ?? '';
    const merchantSecret = this.config.get<string>(ENV_KEYS.PAYHERE_MERCHANT_SECRET)?.trim() ?? '';
    const appId = this.config.get<string>(ENV_KEYS.PAYHERE_APP_ID)?.trim() ?? '';
    const appSecret = this.config.get<string>(ENV_KEYS.PAYHERE_APP_SECRET)?.trim() ?? '';
    const mode = this.config.get<string>(ENV_KEYS.PAYHERE_MODE)?.trim().toLowerCase();
    const returnUrl = this.config.get<string>(ENV_KEYS.PAYHERE_RETURN_URL)?.trim() ?? '';
    const cancelUrl = this.config.get<string>(ENV_KEYS.PAYHERE_CANCEL_URL)?.trim() ?? '';
    const apiUrl = this.config.get<string>(ENV_KEYS.API_URL)?.trim() ?? '';
    return /^\d+$/.test(merchantId) && !!merchantSecret && !!appId && !!appSecret && (mode === 'sandbox' || mode === 'live') &&
      [returnUrl, cancelUrl, apiUrl].every((value) => isHttpsUrl(value));
  }

  async cancelForTenant(tenantId: string): Promise<void> {
    const subscription = await this.dataSource.getRepository(SubscriptionEntity).findOne({ where: { tenantId } });
    if (subscription?.payhereSubscriptionId && subscription.payhereSubscriptionState === PayHereSubscriptionState.ACTIVE) {
      await this.cancelRecurring(subscription.payhereSubscriptionId);
    }
  }

  async assertNoActiveSubscription(tenantId: string): Promise<void> {
    const subscription = await this.dataSource.getRepository(SubscriptionEntity).findOne({ where: { tenantId } });
    if (subscription?.payhereSubscriptionState === PayHereSubscriptionState.ACTIVE) {
      throw new ConflictException('Cancel the active PayHere recurring subscription before changing this plan');
    }
  }

  private async cancelRecurring(subscriptionId: string): Promise<void> {
    if (!/^\d+$/.test(subscriptionId)) throw new BadRequestException('Stored PayHere subscription ID is invalid');
    const numericSubscriptionId = Number(subscriptionId);
    if (!Number.isSafeInteger(numericSubscriptionId)) throw new BadRequestException('Stored PayHere subscription ID is out of range');
    const config = this.payHereManagerConfig();
    const accessToken = await this.getAccessToken(config);
    let response: Response;
    try {
      response = await fetch(`${PAYHERE_API_ORIGINS[config.mode]}/merchant/v1/subscription/cancel`, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ subscription_id: numericSubscriptionId }),
      });
    } catch (error) {
      throw new HttpException('Could not reach PayHere subscription management', HttpStatus.BAD_GATEWAY, { cause: error });
    }
    let responseBody: unknown;
    try {
      responseBody = await response.json() as unknown;
    } catch (error) {
      throw new HttpException('PayHere returned an unreadable subscription-management response', HttpStatus.BAD_GATEWAY, { cause: error });
    }
    const result = isRecord(responseBody) ? responseBody : {};
    if (response.ok && result.status === 1) return;
    const message = typeof result.msg === 'string' ? result.msg : '';
    if (/subscription is already cancelled|subscription is already completed/i.test(message)) return;
    throw new BadGatewayException(`PayHere could not cancel its recurring subscription (HTTP ${response.status})`);
  }

  private async getAccessToken(config: PayHereManagerConfig): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > Date.now()) return this.accessToken.value;
    let response: Response;
    try {
      response = await fetch(`${PAYHERE_API_ORIGINS[config.mode]}/merchant/v1/oauth/token`, {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${config.appId}:${config.appSecret}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ grant_type: 'client_credentials' }),
      });
    } catch (error) {
      throw new HttpException('Could not reach PayHere authentication', HttpStatus.BAD_GATEWAY, { cause: error });
    }
    let responseBody: unknown;
    try {
      responseBody = await response.json() as unknown;
    } catch (error) {
      throw new HttpException('PayHere returned an unreadable authentication response', HttpStatus.BAD_GATEWAY, { cause: error });
    }
    const result = isRecord(responseBody) ? responseBody : {};
    const token = typeof result.access_token === 'string' ? result.access_token : '';
    const expiresIn = typeof result.expires_in === 'number' ? result.expires_in : 0;
    if (!response.ok || !token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new BadGatewayException('PayHere authentication failed; check the merchant API credentials and allowlisted server IP');
    }
    this.accessToken = {
      value: token,
      expiresAt: Date.now() + Math.max(0, expiresIn - 30) * 1000,
    };
    return token;
  }

  async checkout(tenantId: string, userId: string, dto: PayHereCheckoutDto) {
    const config = this.payHereConfig();
    if (!dto.recurringConsent) throw new BadRequestException('Recurring payment authorization is required');
    const [invoice, user] = await Promise.all([
      this.dataSource.getRepository(SubscriptionInvoiceEntity).findOne({ where: { id: dto.invoiceId, tenantId } }),
      this.dataSource.getRepository(UserEntity).findOneOrFail({ where: { id: userId } }),
    ]);
    if (!invoice) throw new NotFoundException('Subscription invoice not found');
    if (invoice.status !== SubscriptionInvoiceStatus.OPEN) throw new ConflictException('Only an open subscription invoice can be paid online');
    if (!['LKR', 'USD'].includes(invoice.currencyCode)) throw new BadRequestException('PayHere subscription payments support LKR and USD only');
    if (invoice.periods < 1 || invoice.periods > 24) throw new BadRequestException('The invoice has an unsupported billing duration');

    const subscription = await this.dataSource.getRepository(SubscriptionEntity).findOne({ where: { id: invoice.subscriptionId, tenantId } });
    if (!subscription) throw new NotFoundException('The subscription for this invoice was not found');
    if (subscription.status === SubscriptionStatus.CANCELLED) throw new ConflictException('Cancelled subscriptions cannot be paid online');
    if (subscription.payhereSubscriptionState === PayHereSubscriptionState.ACTIVE) {
      throw new ConflictException('This subscription already has an active PayHere recurring payment');
    }
    if (subscription.billingPeriod !== invoice.billingPeriod) throw new ConflictException('Invoice billing period is no longer current; contact Balasuriya Group for an updated invoice');
    if (!user.email || !user.firstName || !user.lastName) throw new BadRequestException('Complete the account name and email before paying online');

    const amount = formatPayHereAmount(invoice.amountMinor);
    const orderId = `DF-${invoice.id}`;
    const hash = payHereCheckoutHash(config.merchantId, orderId, amount, invoice.currencyCode, config.merchantSecret);
    const unit = invoice.billingPeriod === BillingPeriod.YEARLY ? 'Year' : 'Month';
    const country = dto.country.trim();
    if (!country) throw new BadRequestException('Country is required for PayHere');
    const returnUrl = new URL(config.returnUrl);
    returnUrl.searchParams.set('paymentStatus', 'return');
    returnUrl.searchParams.set('invoiceId', invoice.id);
    const cancelUrl = new URL(config.cancelUrl);
    cancelUrl.searchParams.set('paymentStatus', 'cancel');
    cancelUrl.searchParams.set('invoiceId', invoice.id);

    await this.dataSource.transaction(async (manager) => {
      const currentInvoice = await manager.findOne(SubscriptionInvoiceEntity, {
        where: { id: invoice.id, tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!currentInvoice || currentInvoice.status !== SubscriptionInvoiceStatus.OPEN ||
        currentInvoice.amountMinor !== invoice.amountMinor || currentInvoice.currencyCode !== invoice.currencyCode) {
        throw new ConflictException('The subscription invoice changed while preparing PayHere checkout');
      }
      const currentSubscription = await manager.findOne(SubscriptionEntity, {
        where: { id: subscription.id, tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!currentSubscription ||
        currentSubscription.status === SubscriptionStatus.CANCELLED ||
        currentSubscription.payhereSubscriptionState === PayHereSubscriptionState.ACTIVE ||
        currentSubscription.billingPeriod !== invoice.billingPeriod) {
        throw new ConflictException('The subscription changed while preparing PayHere checkout');
      }
      await logEvent(manager, currentSubscription, SubscriptionEventType.PAYHERE_CONSENT, {
        userId,
        reason: 'Restaurant owner authorized PayHere recurring subscription billing',
      }, {
        data: {
          invoiceId: invoice.id,
          invoiceNo: invoice.invoiceNo,
          amountMinor: invoice.amountMinor,
          currencyCode: invoice.currencyCode,
          periods: invoice.periods,
          billingPeriod: invoice.billingPeriod,
          termsVersion: 'payhere-recurring-v1',
        },
      });
    });

    return {
      actionUrl: `${PAYHERE_API_ORIGINS[config.mode]}/pay/checkout`,
      fields: {
        merchant_id: config.merchantId,
        return_url: returnUrl.toString(),
        cancel_url: cancelUrl.toString(),
        notify_url: config.notifyUrl,
        first_name: user.firstName,
        last_name: user.lastName,
        email: user.email,
        phone: dto.phone.trim(),
        address: dto.address.trim(),
        city: dto.city.trim(),
        country,
        order_id: orderId,
        items: `DineFlow ${invoice.billingPeriod.toLowerCase()} subscription - ${invoice.invoiceNo}`,
        currency: invoice.currencyCode,
        amount,
        recurrence: `${invoice.periods} ${unit}`,
        duration: 'Forever',
        hash,
      },
    };
  }

  async notify(body: Record<string, unknown>): Promise<{ received: true }> {
    const config = this.payHereNotificationConfig();
    const notification = readNotification(body);
    if (notification.merchant_id !== config.merchantId) throw new UnauthorizedException('PayHere merchant ID is not recognized');
    if (!verifyPayHereNotificationHash(
      notification.md5sig,
      notification.merchant_id,
      notification.order_id,
      notification.payhere_amount,
      notification.payhere_currency,
      notification.status_code,
      config.merchantSecret,
    )) {
      throw new UnauthorizedException('PayHere notification signature is invalid');
    }

    if (notification.status_code === '2' && notification.message_type === 'AUTHORIZATION_SUCCESS') {
      if (!notification.subscription_id) throw new BadRequestException('PayHere authorization did not include its subscription ID');
      await this.recordInitialPayment(notification);
    } else if (notification.status_code === '2' && notification.message_type === 'RECURRING_INSTALLMENT_SUCCESS') {
      if (!notification.subscription_id) throw new BadRequestException('PayHere renewal did not include its subscription ID');
      await this.recordRenewal(notification);
    } else if (notification.status_code === '-3') {
      await this.recordChargeback(notification);
    } else if (notification.message_type === 'RECURRING_STOPPED' || notification.message_type === 'RECURRING_COMPLETE') {
      await this.clearStoppedSubscription(notification);
    } else if (notification.status_code !== '2') {
      this.logger.warn(`PayHere reported a non-success payment status ${notification.status_code} (${notification.message_type ?? 'unknown event'})`);
    } else {
      this.logger.warn(`PayHere sent an unhandled successful notification (${notification.message_type ?? 'unknown event'})`);
    }
    return { received: true };
  }

  private async recordInitialPayment(notification: PayHereNotification): Promise<void> {
    const invoiceId = invoiceIdFromOrder(notification.order_id);
    const amountMinor = payHereAmountMinor(notification.payhere_amount);
    if (amountMinor === null) throw new BadRequestException('PayHere sent an invalid payment amount');
    const reference = `${PAYHERE_PAYMENT_PREFIX}${notification.payment_id}`;
    const now = new Date();
    const grace = this.platformGraceDays();

    const duplicateAuthorizationId = await this.dataSource.transaction(async (manager) => {
      const invoice = await manager.findOne(SubscriptionInvoiceEntity, { where: { id: invoiceId }, lock: { mode: 'pessimistic_write' } });
      if (!invoice) throw new NotFoundException('PayHere invoice was not found');
      const subscription = await manager.findOne(SubscriptionEntity, {
        where: { id: invoice.subscriptionId, tenantId: invoice.tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!subscription) throw new NotFoundException('PayHere subscription was not found');
      const priorPayment = await manager.findOne(SubscriptionPaymentEntity, { where: { method: SubscriptionPaymentMethod.PAYHERE, reference } });
      if (priorPayment) {
        return priorPayment.status === SubscriptionPaymentStatus.REVIEW_REQUIRED &&
          priorPayment.providerSubscriptionId !== subscription.payhereSubscriptionId
          ? priorPayment.providerSubscriptionId
          : null;
      }
      const activeAuthorizationConflict = subscription.payhereSubscriptionState === PayHereSubscriptionState.ACTIVE &&
        subscription.payhereSubscriptionId !== notification.subscription_id;
      const needsReview = invoice.status !== SubscriptionInvoiceStatus.OPEN ||
        amountMinor !== invoice.amountMinor ||
        notification.payhere_currency !== invoice.currencyCode ||
        activeAuthorizationConflict;

      const payment = await manager.save(manager.create(SubscriptionPaymentEntity, {
        tenantId: invoice.tenantId,
        subscriptionId: subscription.id,
        amountMinor,
        currencyCode: notification.payhere_currency,
        paidOn: now.toISOString().slice(0, 10),
        method: SubscriptionPaymentMethod.PAYHERE,
        providerSubscriptionId: notification.subscription_id!,
        status: needsReview ? SubscriptionPaymentStatus.REVIEW_REQUIRED : SubscriptionPaymentStatus.RECEIVED,
        reference,
        vendorInvoiceNo: invoice.vendorInvoiceNo,
        invoiceId: invoice.id,
        periodStart: invoice.periodStart,
        periodEnd: invoice.periodEnd,
        recordedBy: 'PAYHERE',
        note: needsReview
          ? 'PayHere authorization does not match the open invoice or subscription; manager review required'
          : 'Recurring subscription authorized and initial payment received',
      }));
      if (!needsReview) {
        invoice.status = SubscriptionInvoiceStatus.PAID;
        invoice.paidAt = now;
        invoice.paymentId = payment.id;
        await manager.save(invoice);
        subscription.payhereSubscriptionId = notification.subscription_id!;
        subscription.payhereSubscriptionState = PayHereSubscriptionState.ACTIVE;
        subscription.payhereAmountMinor = amountMinor;
        subscription.payhereCurrencyCode = notification.payhere_currency;
        subscription.payherePeriods = invoice.periods;
        subscription.currentPeriodEnd = invoice.periodEnd;
        await manager.save(subscription);
      }

      if (needsReview) {
        this.logger.error(`PayHere initial payment for invoice ${invoice.invoiceNo} needs review; canceling its unlinked recurring authorization`);
      } else {
        const target = statusAfterPayment(invoice.periodEnd, now, grace);
        await applyStatus(manager, subscription, target.to, target.graceEndsAt, { userId: null, reason: 'PayHere subscription payment received' }, {
          paymentId: payment.id,
          invoiceId: invoice.id,
          payhereSubscriptionId: notification.subscription_id,
        });
      }
      await logEvent(manager, subscription, SubscriptionEventType.PAYMENT_RECORDED, {
        userId: null,
        reason: needsReview ? 'PayHere payment requires manager review' : 'PayHere recurring authorization received',
      }, {
        data: { paymentId: payment.id, invoiceId: invoice.id, payherePaymentId: notification.payment_id, needsReview },
      });
      return needsReview ? notification.subscription_id : null;
    });
    if (duplicateAuthorizationId) await this.cancelRecurring(duplicateAuthorizationId);
  }

  private async recordRenewal(notification: PayHereNotification): Promise<void> {
    const amountMinor = payHereAmountMinor(notification.payhere_amount);
    if (amountMinor === null) throw new BadRequestException('PayHere sent an invalid renewal amount');
    const reference = `${PAYHERE_PAYMENT_PREFIX}${notification.payment_id}`;
    const now = new Date();
    const grace = this.platformGraceDays();

    await this.dataSource.transaction(async (manager) => {
      const subscription = await manager.findOne(SubscriptionEntity, {
        where: { payhereSubscriptionId: notification.subscription_id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!subscription) {
        this.logger.error(`PayHere renewal for unknown subscription ${notification.subscription_id} requires reconciliation`);
        throw new NotFoundException('PayHere subscription for this renewal was not found');
      }
      const priorPayment = await manager.findOne(SubscriptionPaymentEntity, { where: { method: SubscriptionPaymentMethod.PAYHERE, reference } });
      if (priorPayment) return;
      const periods = subscription.payherePeriods ?? 1;
      const needsReview = amountMinor !== subscription.payhereAmountMinor || notification.payhere_currency !== subscription.payhereCurrencyCode;
      const { start, end } = paidPeriod(subscription, subscription.billingPeriod, periods, now);
      const invoice = await manager.save(manager.create(SubscriptionInvoiceEntity, {
        tenantId: subscription.tenantId,
        subscriptionId: subscription.id,
        invoiceNo: await nextInvoiceNo(manager, now),
        vendorInvoiceNo: null,
        amountMinor,
        currencyCode: notification.payhere_currency,
        periods,
        billingPeriod: subscription.billingPeriod,
        periodStart: start,
        periodEnd: end,
        dueDate: now.toISOString().slice(0, 10),
        issuedAt: now,
        paidAt: needsReview ? null : now,
        status: needsReview ? SubscriptionInvoiceStatus.OPEN : SubscriptionInvoiceStatus.PAID,
        paymentId: null,
        issuedBy: null,
        note: needsReview ? 'PayHere renewal differs from its original authorization; manager review required' : 'Recurring PayHere renewal',
      }));
      const payment = await manager.save(manager.create(SubscriptionPaymentEntity, {
        tenantId: subscription.tenantId,
        subscriptionId: subscription.id,
        amountMinor,
        currencyCode: notification.payhere_currency,
        paidOn: now.toISOString().slice(0, 10),
        method: SubscriptionPaymentMethod.PAYHERE,
        providerSubscriptionId: notification.subscription_id!,
        status: needsReview ? SubscriptionPaymentStatus.REVIEW_REQUIRED : SubscriptionPaymentStatus.RECEIVED,
        reference,
        vendorInvoiceNo: null,
        invoiceId: invoice.id,
        periodStart: start,
        periodEnd: end,
        recordedBy: 'PAYHERE',
        note: needsReview ? 'PayHere charged an amount or currency different from the original authorization' : null,
      }));
      invoice.paymentId = payment.id;
      await manager.save(invoice);
      if (!needsReview) {
        subscription.currentPeriodEnd = end;
        subscription.reminderSentFor = null;
      }
      await manager.save(subscription);

      await logEvent(manager, subscription, SubscriptionEventType.INVOICE_ISSUED, { userId: null, reason: `PayHere renewal invoice ${invoice.invoiceNo}` }, {
        data: { invoiceId: invoice.id, invoiceNo: invoice.invoiceNo, amountMinor, currencyCode: invoice.currencyCode },
      });
      const target = statusAfterPayment(end, now, grace);
      if (!needsReview && subscription.status !== SubscriptionStatus.CANCELLED) {
        await applyStatus(manager, subscription, target.to, target.graceEndsAt, { userId: null, reason: 'PayHere recurring payment received' }, {
          paymentId: payment.id,
          invoiceId: invoice.id,
        });
      }
      if (needsReview) this.logger.error(`PayHere renewal for DineFlow subscription ${subscription.id} differs from its original authorization`);
      await logEvent(manager, subscription, SubscriptionEventType.PAYMENT_RECORDED, { userId: null, reason: 'PayHere recurring payment received' }, {
        data: { paymentId: payment.id, invoiceId: invoice.id, payherePaymentId: notification.payment_id, needsReview },
      });
    });
  }

  private async recordChargeback(notification: PayHereNotification): Promise<void> {
    const reference = `${PAYHERE_PAYMENT_PREFIX}${notification.payment_id}`;
    const now = new Date();
    const grace = this.platformGraceDays();
    await this.dataSource.transaction(async (manager) => {
      const payment = await manager.findOne(SubscriptionPaymentEntity, {
        where: { method: SubscriptionPaymentMethod.PAYHERE, reference },
        lock: { mode: 'pessimistic_write' },
      });
      if (!payment) {
        this.logger.error(`PayHere chargeback for unknown payment ${notification.payment_id} requires reconciliation`);
        throw new NotFoundException('PayHere payment for this chargeback was not found');
      }
      if (payment.status === SubscriptionPaymentStatus.CHARGEBACK) return;
      const subscription = await manager.findOne(SubscriptionEntity, {
        where: { id: payment.subscriptionId, tenantId: payment.tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!subscription) throw new NotFoundException('Subscription for the PayHere chargeback was not found');
      payment.status = SubscriptionPaymentStatus.CHARGEBACK;
      payment.note = [payment.note, 'PayHere reported this payment as charged back'].filter(Boolean).join('; ').slice(0, 400);
      await manager.save(payment);

      const invoice = payment.invoiceId
        ? await manager.findOne(SubscriptionInvoiceEntity, { where: { id: payment.invoiceId, tenantId: payment.tenantId }, lock: { mode: 'pessimistic_write' } })
        : null;
      if (invoice?.paymentId === payment.id) {
        invoice.status = SubscriptionInvoiceStatus.OPEN;
        invoice.paidAt = null;
        invoice.paymentId = null;
        await manager.save(invoice);
      }
      if (
        subscription.status !== SubscriptionStatus.CANCELLED &&
        subscription.currentPeriodEnd &&
        payment.periodEnd.getTime() >= subscription.currentPeriodEnd.getTime()
      ) {
        subscription.currentPeriodEnd = payment.periodStart;
        await manager.save(subscription);
        await applyStatus(
          manager,
          subscription,
          SubscriptionStatus.PAST_DUE,
          addDays(now, grace),
          { userId: null, reason: 'PayHere reported a subscription payment chargeback' },
          { paymentId: payment.id, invoiceId: invoice?.id },
        );
      }
      await logEvent(manager, subscription, SubscriptionEventType.PAYMENT_CHARGEBACK, {
        userId: null,
        reason: 'PayHere reported a chargeback',
      }, { data: { paymentId: payment.id, invoiceId: invoice?.id, payherePaymentId: notification.payment_id } });
    });
  }

  private async clearStoppedSubscription(notification: PayHereNotification): Promise<void> {
    if (!notification.subscription_id) return;
    await this.dataSource.getRepository(SubscriptionEntity).update(
      { payhereSubscriptionId: notification.subscription_id },
      { payhereSubscriptionState: PayHereSubscriptionState.STOPPED },
    );
  }

  private payHereConfig(): PayHereConfig {
    const merchantId = this.config.get<string>(ENV_KEYS.PAYHERE_MERCHANT_ID)?.trim() ?? '';
    const merchantSecret = this.config.get<string>(ENV_KEYS.PAYHERE_MERCHANT_SECRET)?.trim() ?? '';
    const appId = this.config.get<string>(ENV_KEYS.PAYHERE_APP_ID)?.trim() ?? '';
    const appSecret = this.config.get<string>(ENV_KEYS.PAYHERE_APP_SECRET)?.trim() ?? '';
    const mode = this.config.get<string>(ENV_KEYS.PAYHERE_MODE)?.trim().toLowerCase();
    const returnUrl = this.config.get<string>(ENV_KEYS.PAYHERE_RETURN_URL)?.trim() ?? '';
    const cancelUrl = this.config.get<string>(ENV_KEYS.PAYHERE_CANCEL_URL)?.trim() ?? '';
    const apiUrl = this.config.get<string>(ENV_KEYS.API_URL)?.trim() ?? '';
    if (!/^\d+$/.test(merchantId) || !merchantSecret || !appId || !appSecret ||
      (mode !== 'sandbox' && mode !== 'live') || !returnUrl || !cancelUrl || !apiUrl) {
      throw new ServiceUnavailableException('PayHere is not configured for this DineFlow deployment');
    }
    const url = (value: string, name: string) => {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:') throw new Error();
        return parsed;
      } catch {
        throw new ServiceUnavailableException(`${name} must be a public HTTPS URL`);
      }
    };
    const publicApi = url(apiUrl, 'API_URL');
    const publicReturn = url(returnUrl, 'PAYHERE_RETURN_URL');
    const publicCancel = url(cancelUrl, 'PAYHERE_CANCEL_URL');
    return {
      merchantId,
      merchantSecret,
      appId,
      appSecret,
      mode,
      returnUrl: publicReturn.toString(),
      cancelUrl: publicCancel.toString(),
      notifyUrl: new URL('/billing/payhere/notify', publicApi).toString(),
    };
  }

  private payHereManagerConfig(): PayHereManagerConfig {
    const appId = this.config.get<string>(ENV_KEYS.PAYHERE_APP_ID)?.trim() ?? '';
    const appSecret = this.config.get<string>(ENV_KEYS.PAYHERE_APP_SECRET)?.trim() ?? '';
    const mode = this.config.get<string>(ENV_KEYS.PAYHERE_MODE)?.trim().toLowerCase();
    if (!appId || !appSecret || (mode !== 'sandbox' && mode !== 'live')) {
      throw new ServiceUnavailableException('PayHere subscription management is not configured');
    }
    return { appId, appSecret, mode };
  }

  private payHereNotificationConfig(): PayHereNotificationConfig {
    const merchantId = this.config.get<string>(ENV_KEYS.PAYHERE_MERCHANT_ID)?.trim() ?? '';
    const merchantSecret = this.config.get<string>(ENV_KEYS.PAYHERE_MERCHANT_SECRET)?.trim() ?? '';
    if (!/^\d+$/.test(merchantId) || !merchantSecret) {
      throw new ServiceUnavailableException('PayHere notification verification is not configured');
    }
    return { merchantId, merchantSecret };
  }

  private platformGraceDays(): number {
    return readPlatformSettings((key) => this.config.get<string>(key)).graceDays;
  }
}

function readNotification(body: Record<string, unknown>): PayHereNotification {
  const required = ['merchant_id', 'order_id', 'payment_id', 'payhere_amount', 'payhere_currency', 'status_code', 'md5sig'] as const;
  const parsed = {} as PayHereNotification;
  for (const key of required) {
    const value = body[key];
    if (typeof value !== 'string' || value.length === 0 || value.length > 100) {
      throw new BadRequestException(`PayHere notification is missing ${key}`);
    }
    parsed[key] = value;
  }
  for (const key of ['subscription_id', 'message_type', 'item_rec_status'] as const) {
    const value = body[key];
    if (value !== undefined) {
      if (typeof value !== 'string' || value.length > 100) throw new BadRequestException(`PayHere notification has invalid ${key}`);
      parsed[key] = value;
    }
  }
  return parsed;
}

function invoiceIdFromOrder(orderId: string): string {
  const match = /^DF-([A-Za-z0-9_-]{12})$/.exec(orderId);
  if (!match) throw new BadRequestException('PayHere order ID is not a DineFlow invoice');
  return match[1];
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function nextInvoiceNo(manager: EntityManager, now: Date): Promise<string> {
  const count = await manager.count(SubscriptionInvoiceEntity);
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  return `BG-${now.getUTCFullYear()}-${String(count + 1).padStart(4, '0')}-${suffix}`;
}

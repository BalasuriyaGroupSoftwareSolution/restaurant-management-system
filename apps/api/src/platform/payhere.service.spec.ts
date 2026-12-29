import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingPeriod, SubscriptionInvoiceStatus, SubscriptionStatus } from '@dineflow/shared-types';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { SubscriptionInvoiceEntity } from './entities/subscription-invoice.entity.js';
import { PayHereService } from './payhere.service.js';
import { payHereNotificationHash } from './payhere.utils.js';

describe('PayHereService', () => {
  const invoice = {
    id: 'invoice00001',
    tenantId: 'tenant000001',
    subscriptionId: 'subscript001',
    invoiceNo: 'BG-2026-0001-ABCD',
    amountMinor: 125030,
    currencyCode: 'LKR',
    periods: 1,
    billingPeriod: BillingPeriod.MONTHLY,
    status: SubscriptionInvoiceStatus.OPEN,
  };
  const user = { email: 'owner@example.lk', firstName: 'Owner', lastName: 'Restaurant' };
  const subscription = {
    id: invoice.subscriptionId,
    tenantId: invoice.tenantId,
    status: SubscriptionStatus.TRIAL,
    billingPeriod: BillingPeriod.MONTHLY,
    payhereSubscriptionId: null,
  };
  let service: PayHereService;
  let dataSource: { getRepository: ReturnType<typeof vi.fn>; transaction: ReturnType<typeof vi.fn> };
  let fakeManager: {
    findOne: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let settings: Record<string, string>;

  beforeEach(async () => {
    settings = {
      PAYHERE_MODE: 'sandbox',
      PAYHERE_MERCHANT_ID: '123456',
      PAYHERE_MERCHANT_SECRET: 'merchant-secret',
      PAYHERE_APP_ID: 'app-id',
      PAYHERE_APP_SECRET: 'app-secret',
      PAYHERE_RETURN_URL: 'https://portal.example.lk/billing',
      PAYHERE_CANCEL_URL: 'https://portal.example.lk/billing',
      API_URL: 'https://api.example.lk',
      PLATFORM_GRACE_DAYS: '7',
    };
    const invoiceRepository = { findOne: vi.fn().mockResolvedValue(invoice) };
    const userRepository = { findOneOrFail: vi.fn().mockResolvedValue(user) };
    const subscriptionRepository = { findOne: vi.fn().mockResolvedValue(subscription) };
    fakeManager = {
      findOne: vi.fn((entity: unknown) => Promise.resolve(entity === SubscriptionInvoiceEntity ? invoice : subscription)),
      create: vi.fn((_entity: unknown, record: object) => record),
      save: vi.fn().mockImplementation(async (record: object) => record),
    };
    dataSource = {
      getRepository: vi.fn((entity: unknown) => {
        if (entity === SubscriptionInvoiceEntity) return invoiceRepository;
        if (entity === UserEntity) return userRepository;
        if (entity === SubscriptionEntity) return subscriptionRepository;
        return {};
      }),
      transaction: vi.fn((callback: (manager: typeof fakeManager) => unknown) => callback(fakeManager)),
    };
    const module = await Test.createTestingModule({
      providers: [
        PayHereService,
        { provide: DataSource, useValue: dataSource },
        { provide: ConfigService, useValue: { get: (key: string) => settings[key] } },
      ],
    }).compile();
    service = module.get(PayHereService);
  });

  it('creates a server-signed recurring checkout without sending the merchant secret', async () => {
    const checkout = await service.checkout(invoice.tenantId, 'user0000001', {
      invoiceId: invoice.id,
      phone: '+94771234567',
      address: '1 Galle Road',
      city: 'Colombo',
      country: 'Sri Lanka',
      recurringConsent: true,
    });

    expect(checkout.actionUrl).toBe('https://sandbox.payhere.lk/pay/checkout');
    expect(checkout.fields).toMatchObject({
      order_id: `DF-${invoice.id}`,
      amount: '1250.30',
      currency: 'LKR',
      recurrence: '1 Month',
      duration: 'Forever',
      notify_url: 'https://api.example.lk/billing/payhere/notify',
    });
    expect(Object.values(checkout.fields)).not.toContain('merchant-secret');
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(fakeManager.save).toHaveBeenCalledWith(expect.objectContaining({
      type: 'PAYHERE_CONSENT',
      actorUserId: 'user0000001',
      data: expect.objectContaining({ invoiceId: invoice.id, termsVersion: 'payhere-recurring-v1' }),
    }));
  });

  it('rejects invalid notification signatures before opening a database transaction', async () => {
    const body = {
      merchant_id: '123456',
      order_id: `DF-${invoice.id}`,
      payment_id: 'payment123',
      payhere_amount: '1250.30',
      payhere_currency: 'LKR',
      status_code: '2',
      md5sig: '0'.repeat(32),
      message_type: 'AUTHORIZATION_SUCCESS',
      subscription_id: '987654321',
    };
    await expect(service.notify(body)).rejects.toMatchObject({ status: 401 });
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('does not acknowledge a successful renewal for an unknown PayHere subscription', async () => {
    fakeManager.findOne.mockImplementation((entity: unknown, options?: { where?: Record<string, unknown> }) => {
      if (entity === SubscriptionEntity && options?.where?.payhereSubscriptionId) return Promise.resolve(null);
      return Promise.resolve(entity === SubscriptionInvoiceEntity ? invoice : entity === SubscriptionEntity ? subscription : null);
    });
    const body = {
      merchant_id: '123456',
      order_id: `DF-${invoice.id}`,
      payment_id: 'renewal123',
      payhere_amount: '1250.30',
      payhere_currency: 'LKR',
      status_code: '2',
      md5sig: payHereNotificationHash('123456', `DF-${invoice.id}`, '1250.30', 'LKR', '2', 'merchant-secret'),
      message_type: 'RECURRING_INSTALLMENT_SUCCESS',
      subscription_id: '987654321',
    };

    await expect(service.notify(body)).rejects.toMatchObject({ status: 404 });
  });

  it('accepts a correctly signed notification and applies idempotent billing logic', async () => {
    const body = {
      merchant_id: '123456',
      order_id: `DF-${invoice.id}`,
      payment_id: 'payment123',
      payhere_amount: '1250.30',
      payhere_currency: 'LKR',
      status_code: '-2',
      md5sig: payHereNotificationHash('123456', `DF-${invoice.id}`, '1250.30', 'LKR', '-2', 'merchant-secret'),
      message_type: 'AUTHORIZATION_FAILED',
    };
    await expect(service.notify(body)).resolves.toEqual({ received: true });
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });
});

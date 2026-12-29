/**
 * Platform level (Stage 13): Balasuriya Group runs DineFlow Cloud and sells it
 * to restaurants (tenants) as a subscription.
 *
 * These types are about Balasuriya Group's OWN business with its customers.
 * They have nothing to do with the restaurants' sales or their tax documents
 * (see documents.ts and the tax-core packages), and must stay separate.
 */

/** Balasuriya Group staff. Kept apart from restaurant staff roles on purpose. */
export const PlatformRole = {
  /** Can see every restaurant's setup, plan, tills and log. Cannot change anything. */
  SUPPORT: 'SUPPORT',
  /** SUPPORT, plus: plans, suspend/reactivate, record payments, manage platform admins. */
  SUPER: 'SUPER',
} as const;
export type PlatformRole = (typeof PlatformRole)[keyof typeof PlatformRole];

/**
 * A restaurant's subscription. The subscription decides the tenant's status:
 * SUSPENDED and CANCELLED make the tenant SUSPENDED, everything else ACTIVE.
 */
export const SubscriptionStatus = {
  /** Free trial: everything in the plan until trialEndsAt. */
  TRIAL: 'TRIAL',
  /** Paid until currentPeriodEnd. */
  ACTIVE: 'ACTIVE',
  /** Period or trial ended and not paid. Works as normal, with a warning, until graceEndsAt. */
  PAST_DUE: 'PAST_DUE',
  /** Grace ended, or suspended by Balasuriya Group. Website blocked, tills sell offline but do not upload. */
  SUSPENDED: 'SUSPENDED',
  /** The customer left. Data is kept, never deleted for non-payment. */
  CANCELLED: 'CANCELLED',
} as const;
export type SubscriptionStatus = (typeof SubscriptionStatus)[keyof typeof SubscriptionStatus];

export const BillingPeriod = {
  MONTHLY: 'MONTHLY',
  YEARLY: 'YEARLY',
} as const;
export type BillingPeriod = (typeof BillingPeriod)[keyof typeof BillingPeriod];

export const PayHereSubscriptionState = {
  ACTIVE: 'ACTIVE',
  STOPPED: 'STOPPED',
} as const;
export type PayHereSubscriptionState = (typeof PayHereSubscriptionState)[keyof typeof PayHereSubscriptionState];

/** How a subscription payment reached Balasuriya Group. Card payments online come in a later stage. */
export const SubscriptionPaymentMethod = {
  PAYHERE: 'PAYHERE',
  BANK_TRANSFER: 'BANK_TRANSFER',
  CHEQUE: 'CHEQUE',
  CASH: 'CASH',
  OTHER: 'OTHER',
} as const;
export type SubscriptionPaymentMethod = (typeof SubscriptionPaymentMethod)[keyof typeof SubscriptionPaymentMethod];

export const SubscriptionPaymentStatus = {
  RECEIVED: 'RECEIVED',
  REVIEW_REQUIRED: 'REVIEW_REQUIRED',
  CHARGEBACK: 'CHARGEBACK',
} as const;
export type SubscriptionPaymentStatus = (typeof SubscriptionPaymentStatus)[keyof typeof SubscriptionPaymentStatus];

/** One line in a subscription's log. Every change is logged with who, when and why. */
export const SubscriptionEventType = {
  STARTED: 'STARTED',
  PLAN_CHANGED: 'PLAN_CHANGED',
  STATUS_CHANGED: 'STATUS_CHANGED',
  PAYMENT_RECORDED: 'PAYMENT_RECORDED',
  PAYMENT_CHARGEBACK: 'PAYMENT_CHARGEBACK',
  PAYHERE_CONSENT: 'PAYHERE_CONSENT',
  REMINDER_SENT: 'REMINDER_SENT',
  INVOICE_ISSUED: 'INVOICE_ISSUED',
  INVOICE_VOIDED: 'INVOICE_VOIDED',
} as const;
export type SubscriptionEventType = (typeof SubscriptionEventType)[keyof typeof SubscriptionEventType];

export const SubscriptionInvoiceStatus = {
  OPEN: 'OPEN',
  PAID: 'PAID',
  VOID: 'VOID',
} as const;
export type SubscriptionInvoiceStatus = (typeof SubscriptionInvoiceStatus)[keyof typeof SubscriptionInvoiceStatus];

/**
 * How new restaurants join. Set with PLATFORM_SIGNUP_MODE on the API.
 * - trial: anyone with an account can create a restaurant; it starts on a free trial.
 * - invite: only Balasuriya Group creates restaurants (Platform > Restaurants > New restaurant).
 */
export const SignupMode = {
  TRIAL: 'trial',
  INVITE: 'invite',
} as const;
export type SignupMode = (typeof SignupMode)[keyof typeof SignupMode];

export interface PlanSummary {
  id: string;
  code: string;
  name: string;
  currencyCode: string;
  monthlyPriceMinor: number;
  yearlyPriceMinor: number;
  /** null = no limit. */
  maxBranches: number | null;
  /** null = no limit. Counts tills that are not disabled or lost. */
  maxTerminals: number | null;
  /** Shown to customers; not enforced. */
  features: string[];
  active: boolean;
  sortOrder: number;
}

export interface PlanUsage {
  branches: number;
  terminals: number;
}

export interface SubscriptionInvoiceSummary {
  id: string;
  invoiceNo: string;
  vendorInvoiceNo: string | null;
  tenantId: string;
  subscriptionId: string;
  amountMinor: number;
  currencyCode: string;
  periods: number;
  billingPeriod: BillingPeriod;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  issuedAt: string;
  paidAt: string | null;
  status: SubscriptionInvoiceStatus;
  note: string | null;
  paymentId: string | null;
}

/** What the restaurant owner sees on the Billing page (GET /billing). */
export interface TenantBilling {
  tenantId: string;
  tenantName: string;
  status: SubscriptionStatus | null;
  plan: PlanSummary | null;
  billingPeriod: BillingPeriod | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  usage: PlanUsage;
  invoices: SubscriptionInvoiceSummary[];
  payments: {
    id: string;
    paidOn: string;
    amountMinor: number;
    currencyCode: string;
    method: SubscriptionPaymentMethod;
    status: SubscriptionPaymentStatus;
    reference: string | null;
    vendorInvoiceNo: string | null;
    invoiceId: string | null;
    periodStart: string;
    periodEnd: string;
  }[];
  /** How to pay Balasuriya Group (bank details), from PLATFORM_PAYMENT_INSTRUCTIONS. */
  paymentInstructions: string | null;
  /** True when a hosted PayHere checkout can be created for an open invoice. */
  payHereAvailable: boolean;
  /** Whether this subscription currently has an active PayHere recurring authorization. */
  hasPayHereSubscription: boolean;
}

export interface PosUpdateManifest {
  version: string;
  channel: string;
  fileName: string;
  downloadUrl: string;
  sha512: string;
  sha256: string | null;
  sizeBytes: number | null;
  releaseNotes: string | null;
  mandatory: boolean;
  /** Share of tills (0-100) offered this release; the rest stay on the previous one. */
  rolloutPercent: number;
  publishedAt: string;
}

export interface PosReleaseSummary extends PosUpdateManifest {
  id: string;
  active: boolean;
}

export const DatabaseBackupStatus = {
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
} as const;
export type DatabaseBackupStatus = (typeof DatabaseBackupStatus)[keyof typeof DatabaseBackupStatus];

export const DatabaseBackupTrigger = {
  SCHEDULED: 'SCHEDULED',
  MANUAL: 'MANUAL',
} as const;
export type DatabaseBackupTrigger = (typeof DatabaseBackupTrigger)[keyof typeof DatabaseBackupTrigger];

export interface DatabaseBackupSummary {
  id: string;
  status: DatabaseBackupStatus;
  trigger: DatabaseBackupTrigger;
  method: 'pg_dump' | 'logical';
  databaseKey: string | null;
  databaseBytes: number | null;
  databaseSha256: string | null;
  documentsKey: string | null;
  documentsBytes: number | null;
  documentsSha256: string | null;
  taxDocumentCount: number;
  durationMs: number;
  prunedCount: number;
  error: string | null;
  createdAt: string;
}

export interface BackupSettingsSummary {
  enabled: boolean;
  retentionDays: number;
  schedule: string;
  timeZone: string;
  prefix: string;
}


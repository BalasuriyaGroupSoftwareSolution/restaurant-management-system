/**
 * Feature entitlements: which paid features a restaurant may use.
 *
 * A feature is on when the restaurant's subscription is usable and either its
 * plan includes the feature (plan_feature) or the restaurant has an ACTIVE
 * add-on, trial or grant for it (tenant_feature). The code only ever asks for
 * a feature key, never for a plan name. Keys are part of the till sync
 * contract: add new ones, never rename or reuse old ones.
 */
export const FeatureKey = {
  VOUCHER_BASIC: 'voucher.basic',
  VOUCHER_DISCOUNT: 'voucher.discount',
  VOUCHER_GIFT_CARD: 'voucher.gift_card',
  VOUCHER_BULK_GENERATION: 'voucher.bulk_generation',
  VOUCHER_CORPORATE: 'voucher.corporate',
  VOUCHER_EMPLOYEE_ALLOCATION: 'voucher.employee_allocation',
  VOUCHER_ADVANCED_ANALYTICS: 'voucher.advanced_analytics',
  VOUCHER_MULTI_BRANCH: 'voucher.multi_branch',
  VOUCHER_EXPORT: 'voucher.export',
  // Module catalogue (expansion plan, migration AddModuleCatalogue1797300000000).
  POS_CORE: 'pos.core',
  POS_OFFLINE: 'pos.offline',
  MENU_BASIC: 'menu.basic',
  REPORTS_BASIC: 'reports.basic',
  TAX_DOCUMENTS: 'tax.documents',
  TAX_RAMIS: 'tax.ramis',
  KDS_BASIC: 'kds.basic',
  KDS_MULTI_DEVICE: 'kds.multi_device',
  KDS_ANALYTICS: 'kds.analytics',
  INVENTORY_BASIC: 'inventory.basic',
  INVENTORY_ADVANCED: 'inventory.advanced',
  RECIPES_BASIC: 'recipes.basic',
  RECIPES_COSTING: 'recipes.costing',
  PURCHASING_BASIC: 'purchasing.basic',
  WASTE_ANALYTICS: 'waste.analytics',
  CRM_BASIC: 'crm.basic',
  CRM_ADVANCED: 'crm.advanced',
  PROMOTIONS_BASIC: 'promotions.basic',
  PROMOTIONS_PERSONALISED: 'promotions.personalised',
  LOYALTY_BASIC: 'loyalty.basic',
  LOYALTY_TIERS: 'loyalty.tiers',
  LOYALTY_ADVANCED_REWARDS: 'loyalty.advanced_rewards',
  LOYALTY_VOUCHER_CONVERSION: 'loyalty.voucher_conversion',
  MARKETING_BASIC: 'marketing.basic',
  MARKETING_SMS: 'marketing.sms',
  MARKETING_WHATSAPP: 'marketing.whatsapp',
  FEEDBACK: 'feedback.basic',
  TABLES_BASIC: 'tables.basic',
  RESERVATIONS: 'reservations.basic',
  WAITER: 'waiter.basic',
  KIOSK: 'kiosk.basic',
  ONLINE_ORDERING: 'online_ordering.basic',
  DELIVERY: 'delivery.basic',
  CASH_BASIC: 'cash.basic',
  FINANCE_ADVANCED: 'finance.advanced',
  HR_BASIC: 'hr.basic',
  HR_ATTENDANCE: 'hr.attendance',
  HR_ROSTERING: 'hr.rostering',
  ACCOUNTING_INTEGRATION: 'accounting.integration',
  MULTI_BRANCH: 'multi_branch.basic',
  MULTI_BRANCH_REGIONS: 'multi_branch.regions',
  ANALYTICS_ADVANCED: 'analytics.advanced',
  ANALYTICS_FORECASTING: 'analytics.forecasting',
  MENU_ENGINEERING: 'menu_engineering.basic',
  AUDIT_ADVANCED: 'audit.advanced',
  FRANCHISE: 'franchise.basic',
  MEAL_PLANS: 'meal_plans.basic',
  CATERING: 'catering.basic',
  AI_ASSISTANT: 'ai_assistant.basic',
  MARKET_INSIGHTS: 'market_insights.basic',
} as const;
export type FeatureKey = (typeof FeatureKey)[keyof typeof FeatureKey] | (string & {});

/**
 * Names of limits a feature can carry (plan_feature.limits, tenant_feature.limits).
 * A missing limit or null means no limit.
 */
export const FeatureLimit = {
  MAX_BATCH_SIZE: 'maxBatchSize',
  MONTHLY_VOUCHERS: 'monthlyVouchers',
  MAX_ACTIVE_CAMPAIGNS: 'maxActiveCampaigns',
  MAX_CORPORATE_ACCOUNTS: 'maxCorporateAccounts',
  MAX_BRANCHES: 'maxBranches',
} as const;
export type FeatureLimit = (typeof FeatureLimit)[keyof typeof FeatureLimit] | (string & {});
export type FeatureLimits = Record<string, number | null>;

/**
 * A restaurant's own row for one feature (an add-on, trial or grant).
 * - REQUESTED: the owner asked; nobody has looked yet.
 * - PENDING_APPROVAL: bought or confirmed by the restaurant, waiting for Balasuriya Group.
 * - APPROVED: agreed, not switched on yet (for example waiting for payment or a start date).
 * - ACTIVE: switched on.
 * - REJECTED, CANCELLED: not on.
 * - SUSPENDED: switched off by Balasuriya Group; also overrides the plan.
 * - EXPIRED: a trial or fixed period ended.
 */
export const TenantFeatureStatus = {
  REQUESTED: 'REQUESTED',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
} as const;
export type TenantFeatureStatus = (typeof TenantFeatureStatus)[keyof typeof TenantFeatureStatus];

/** Why a restaurant has a feature row: a paid add-on, a free trial, or a free grant by Balasuriya Group. */
export const TenantFeatureSource = {
  ADDON: 'ADDON',
  TRIAL: 'TRIAL',
  GRANT: 'GRANT',
} as const;
export type TenantFeatureSource = (typeof TenantFeatureSource)[keyof typeof TenantFeatureSource];

export const FeatureRequestStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;
export type FeatureRequestStatus = (typeof FeatureRequestStatus)[keyof typeof FeatureRequestStatus];

/** The answer to "may this restaurant use this feature?". */
export interface FeatureEntitlement {
  key: string;
  allowed: boolean;
  /** Where it comes from when allowed. NO_SUBSCRIPTION: a restaurant without a subscription (old data) has everything. */
  source: 'PLAN' | 'ADDON' | 'TRIAL' | 'GRANT' | 'NO_SUBSCRIPTION' | null;
  limits: FeatureLimits;
  /** Why not, when not allowed. */
  reason: 'NOT_IN_PLAN' | 'SUSPENDED' | 'SUBSCRIPTION_INACTIVE' | 'UNKNOWN_FEATURE' | 'FEATURE_RETIRED' | null;
  /** Until when, for a trial or a fixed-period add-on. */
  endsAt: string | null;
}

/** One feature as the restaurant's Billing > Add-ons page shows it. */
export interface FeatureOffer {
  key: string;
  name: string;
  description: string;
  category: string;
  entitlement: FeatureEntitlement;
  addonAvailable: boolean;
  addonMonthlyMinor: number | null;
  trialDays: number;
  /** The restaurant's own add-on row, if any. */
  tenantStatus: TenantFeatureStatus | null;
  /** An open request, if any. */
  pendingRequestId: string | null;
}

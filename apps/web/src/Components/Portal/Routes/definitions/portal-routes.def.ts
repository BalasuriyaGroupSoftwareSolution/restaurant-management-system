import { COMMON_ROUTES } from '../../../Common/Routes/definitions/common-routes.def';

export const PORTAL_ROUTES = {
  ...COMMON_ROUTES,
  MENU: 'menu',
  ORDERS: 'orders',
  CUSTOMERS: 'customers',
  CUSTOMERS_ALL: 'customers/all',
  CUSTOMER: 'customers/all/:id',
  PROMOTIONS: 'promotions',
  PROMOTIONS_ALL: 'promotions/all',
  PROMOTION_NEW: 'promotions/new',
  PROMOTION: 'promotions/all/:id',
  PROMOTION_EDIT: 'promotions/all/:id/edit',
  TAX_DOCUMENTS: 'tax-documents',
  REPORTS: 'reports',
  STOCK: 'stock',
  TILLS: 'tills',
  SETUP: 'setup',
  STAFF: 'staff',
  BILLING: 'billing',
  // Stage 13: Balasuriya Group's platform area (platform admins only)
  PLATFORM: 'platform',
  PLATFORM_TENANT: 'platform/tenants/:id',
  PLATFORM_PLANS: 'platform/plans',
  PLATFORM_ADMINS: 'platform/admins',
  PLATFORM_BACKUPS: 'platform/backups',
  PLATFORM_UPDATES: 'platform/updates',
} as const;

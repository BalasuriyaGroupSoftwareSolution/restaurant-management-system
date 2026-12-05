import { COMMON_ROUTES } from '../../../Common/Routes/definitions/common-routes.def';

export const PORTAL_ROUTES = {
  ...COMMON_ROUTES,
  MENU: 'menu',
  ORDERS: 'orders',
  TAX_DOCUMENTS: 'tax-documents',
  REPORTS: 'reports',
  STOCK: 'stock',
  TILLS: 'tills',
  SETUP: 'setup',
} as const;

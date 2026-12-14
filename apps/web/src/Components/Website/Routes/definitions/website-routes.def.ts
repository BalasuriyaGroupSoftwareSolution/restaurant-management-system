import { COMMON_ROUTES } from '../../../Common/Routes/definitions/common-routes.def';

export const WEBSITE_ROUTES = {
  ...COMMON_ROUTES,
  /** A restaurant branch's public table booking page. */
  BOOK: 'book/:slug/:branch',
  /** A kitchen screen that reads tickets through the cloud (branch hub backup). */
  KITCHEN_SCREEN: 'kitchen-screen',
} as const;

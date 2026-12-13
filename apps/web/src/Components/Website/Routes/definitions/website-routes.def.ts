import { COMMON_ROUTES } from '../../../Common/Routes/definitions/common-routes.def';

export const WEBSITE_ROUTES = {
  ...COMMON_ROUTES,
  /** A restaurant branch's public table booking page. */
  BOOK: 'book/:slug/:branch',
} as const;

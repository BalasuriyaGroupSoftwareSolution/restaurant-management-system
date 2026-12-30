import { COMMON_ROUTES } from '../../../Common/Routes/definitions/common-routes.def';

export const WEBSITE_ROUTES = {
  ...COMMON_ROUTES,
  /** A restaurant branch's public table booking page. */
  BOOK: 'book/:slug/:branch',
  /** A kitchen screen that reads tickets through the cloud (branch hub backup). */
  KITCHEN_SCREEN: 'kitchen-screen',
  /** A restaurant branch's own online store (pickup and delivery). */
  ORDER: 'order/:slug/:branch',
  /** A customer's order progress; the token is in the link's #t=. */
  ORDER_TRACK: 'order-track',
  /** A self-service kiosk, connected once with a link from the back office. */
  KIOSK: 'kiosk',
  /** A waiter's phone, connected once with a link from the back office. */
  WAITER: 'waiter',
  /** A guest's feedback form for a branch; ?r= carries the receipt number from the QR code. */
  FEEDBACK: 'feedback/:slug/:branch',
  /** Stop marketing emails; the token is in the link's #t=. */
  UNSUBSCRIBE: 'unsubscribe',
  TERMS: 'terms',
  PRIVACY: 'privacy',
  REFUNDS: 'refunds',
} as const;

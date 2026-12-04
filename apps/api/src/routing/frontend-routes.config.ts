export const FRONTEND_ROUTES = {
  RESET_PASSWORD: 'reset-password',
  EMAIL_VERIFICATION: 'verify-email',
  AUTH_CALLBACK: 'auth/callback',
  AUTH_LOGIN: 'auth/login',
} as const;

export type FrontendRoute = (typeof FRONTEND_ROUTES)[keyof typeof FRONTEND_ROUTES];

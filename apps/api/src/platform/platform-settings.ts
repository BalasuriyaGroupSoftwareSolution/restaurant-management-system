import { SignupMode } from '@dineflow/shared-types';

/** Platform settings from the API's environment (apps/api/.env). All have safe defaults. */
export interface PlatformSettings {
  /** PLATFORM_SIGNUP_MODE: trial (default) or invite. */
  signupMode: SignupMode;
  /** PLATFORM_TRIAL_DAYS, default 14. */
  trialDays: number;
  /** PLATFORM_GRACE_DAYS, default 7. */
  graceDays: number;
  /** PLATFORM_TRIAL_PLAN: plan code a self-signed-up restaurant trials, default BUSINESS. */
  trialPlanCode: string;
  /** PLATFORM_REMINDER_DAYS: email the owner this many days before a trial or paid period ends, default 3. */
  reminderDays: number;
  /** PLATFORM_PAYMENT_INSTRUCTIONS: bank details shown on the owner's Billing page. */
  paymentInstructions: string | null;
}

export const PLATFORM_ENV = {
  SIGNUP_MODE: 'PLATFORM_SIGNUP_MODE',
  TRIAL_DAYS: 'PLATFORM_TRIAL_DAYS',
  GRACE_DAYS: 'PLATFORM_GRACE_DAYS',
  TRIAL_PLAN: 'PLATFORM_TRIAL_PLAN',
  REMINDER_DAYS: 'PLATFORM_REMINDER_DAYS',
  PAYMENT_INSTRUCTIONS: 'PLATFORM_PAYMENT_INSTRUCTIONS',
} as const;

function wholeNumber(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 365) {
    throw new Error(`${name} must be a whole number of days from 0 to 365, got "${raw}"`);
  }
  return n;
}

export function readPlatformSettings(get: (key: string) => string | undefined): PlatformSettings {
  const mode = (get(PLATFORM_ENV.SIGNUP_MODE) ?? '').trim().toLowerCase() || SignupMode.TRIAL;
  if (mode !== SignupMode.TRIAL && mode !== SignupMode.INVITE) {
    throw new Error(`${PLATFORM_ENV.SIGNUP_MODE} must be "trial" or "invite", got "${mode}"`);
  }
  return {
    signupMode: mode,
    trialDays: wholeNumber(get(PLATFORM_ENV.TRIAL_DAYS), 14, PLATFORM_ENV.TRIAL_DAYS),
    graceDays: wholeNumber(get(PLATFORM_ENV.GRACE_DAYS), 7, PLATFORM_ENV.GRACE_DAYS),
    trialPlanCode: (get(PLATFORM_ENV.TRIAL_PLAN) ?? '').trim().toUpperCase() || 'BUSINESS',
    reminderDays: wholeNumber(get(PLATFORM_ENV.REMINDER_DAYS), 3, PLATFORM_ENV.REMINDER_DAYS),
    paymentInstructions: get(PLATFORM_ENV.PAYMENT_INSTRUCTIONS)?.trim() || null,
  };
}

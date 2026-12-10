import { readPlatformSettings } from './platform-settings.js';

const from = (env: Record<string, string>) => readPlatformSettings((k) => env[k]);

describe('Stage 13 platform settings', () => {
  it('uses the agreed defaults when nothing is set', () => {
    expect(from({})).toEqual({ signupMode: 'trial', trialDays: 14, graceDays: 7, trialPlanCode: 'BUSINESS', reminderDays: 3, paymentInstructions: null });
  });

  it('reads invite-only mode and custom days', () => {
    expect(from({ PLATFORM_SIGNUP_MODE: 'Invite', PLATFORM_GRACE_DAYS: '10', PLATFORM_TRIAL_PLAN: 'starter' })).toMatchObject({
      signupMode: 'invite',
      graceDays: 10,
      trialPlanCode: 'STARTER',
    });
  });

  it('refuses nonsense instead of guessing', () => {
    expect(() => from({ PLATFORM_SIGNUP_MODE: 'open' })).toThrow('trial');
    expect(() => from({ PLATFORM_GRACE_DAYS: 'seven' })).toThrow('PLATFORM_GRACE_DAYS');
  });
});

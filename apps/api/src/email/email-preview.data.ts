import type { EmailContent } from './interfaces/email-content.interface.js';
import { createEmailVerificationEmail } from './templates/email-verification.template.js';
import { createPasswordResetEmail } from './templates/password-reset.template.js';

export interface PreviewTemplate {
  name: string;
  description: string;
  trigger: string;
  generate: () => EmailContent;
}

const PREVIEW_APP_URL = 'https://app.balasuriya-software.com';

export const emailTemplates: Record<string, PreviewTemplate> = {
  'email-verification': {
    name: 'Email verification',
    description: 'Sent after signup, or when verification is resent.',
    trigger: 'POST /auth/resend-verification (account is Pending)',
    generate: () =>
      createEmailVerificationEmail({
        firstName: 'Alex',
        productName: 'Odysseus',
        verificationUrl: `${PREVIEW_APP_URL}/verify-email?token=sample-verification-token`,
      }),
  },
  'password-reset': {
    name: 'Password reset',
    description: 'Sent when a user asks to reset their password.',
    trigger: 'POST /auth/forgot-password',
    generate: () =>
      createPasswordResetEmail({
        firstName: 'Alex',
        productName: 'Odysseus',
        resetUrl: `${PREVIEW_APP_URL}/reset-password?token=sample-reset-token`,
      }),
  },
};

import type { EmailContent } from '../interfaces/email-content.interface.js';
import { createBaseTemplate } from './_shared/base-template.js';
import { createButton, escapeHtml } from './_shared/helpers.js';

export interface EmailVerificationEmailData {
  firstName: string;
  verificationUrl: string;
  productName: string;
}

export function createEmailVerificationEmail(
  data: EmailVerificationEmailData,
): EmailContent {
  const content = `
    <h1>Confirm your email address</h1>
    <p>Hi ${escapeHtml(data.firstName)},</p>
    <p>
      Thanks for signing up to ${escapeHtml(data.productName)}.
      Please verify your email address to activate your account.
    </p>
    ${createButton({ text: 'Verify email address', url: data.verificationUrl })}
    <p>If you did not create an account, you can safely ignore this email.</p>
  `;

  return {
    subject: 'Confirm your email address',
    html: createBaseTemplate({ content, productName: data.productName }),
    text: [
      `Hi ${data.firstName},`,
      `Thanks for signing up to ${data.productName}. Verify your email address to activate your account:`,
      data.verificationUrl,
      'If you did not create an account, you can safely ignore this email.',
    ].join('\n\n'),
  };
}

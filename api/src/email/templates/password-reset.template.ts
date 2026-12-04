import type { EmailContent } from '../interfaces/email-content.interface.js';
import { createBaseTemplate } from './_shared/base-template.js';
import { createButton, escapeHtml } from './_shared/helpers.js';

export interface PasswordResetEmailData {
  firstName: string;
  resetUrl: string;
  productName: string;
}

export function createPasswordResetEmail(
  data: PasswordResetEmailData,
): EmailContent {
  const content = `
    <h1>Reset your password</h1>
    <p>Hi ${escapeHtml(data.firstName)},</p>
    <p>
      We received a request to reset the password for your
      ${escapeHtml(data.productName)} account. Use the button below to choose a new password.
      The link expires shortly and can be used once.
    </p>
    ${createButton({ text: 'Reset password', url: data.resetUrl })}
    <p>If you did not request this, you can safely ignore this email. Your password will not change.</p>
  `;

  return {
    subject: 'Reset your password',
    html: createBaseTemplate({ content, productName: data.productName }),
    text: [
      `Hi ${data.firstName},`,
      `We received a request to reset the password for your ${data.productName} account. Choose a new password here (the link expires shortly and can be used once):`,
      data.resetUrl,
      'If you did not request this, you can safely ignore this email. Your password will not change.',
    ].join('\n\n'),
  };
}

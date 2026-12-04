import { escapeHtml } from './helpers.js';

export interface BaseTemplateConfig {
  content: string;
  productName: string;
}

/**
 * Unstyled base layout shared by every email.
 * Add branding (fonts, colours, logo) here once the design is ready.
 */
export function createBaseTemplate({
  content,
  productName,
}: BaseTemplateConfig): string {
  const name = escapeHtml(productName);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${name}</title>
  </head>
  <body>
    <table role="presentation" width="100%">
      <tr>
        <td>
          <h2>${name}</h2>
          ${content}
          <hr>
          <p>&copy; ${new Date().getFullYear()} ${name}. All rights reserved.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

import {
  Controller,
  Get,
  NotFoundException,
  Param,
  UseGuards,
} from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator.js';
import { DevOnlyGuard } from '../common/dev-only.guard.js';
import { emailTemplates } from './email-preview.data.js';
import { escapeHtml } from './templates/_shared/helpers.js';

@Public()
@UseGuards(DevOnlyGuard)
@Controller('email-previews')
export class EmailPreviewController {
  @Get()
  list(): string {
    const items = Object.entries(emailTemplates)
      .map(
        ([key, template]) => `
          <li>
            <a href="/email-previews/${escapeHtml(key)}">${escapeHtml(template.name)}</a>
            <div>${escapeHtml(template.description)}</div>
            <div>Trigger: ${escapeHtml(template.trigger)}</div>
          </li>`,
      )
      .join('');

    return `<!DOCTYPE html><html><head><title>Email previews</title></head><body><h1>Email previews</h1><ul>${items}</ul></body></html>`;
  }

  @Get(':key')
  preview(@Param('key') key: string): string {
    const template = emailTemplates[key];
    if (!template) {
      throw new NotFoundException(`Template '${key}' not found`);
    }
    return template.generate().html;
  }
}

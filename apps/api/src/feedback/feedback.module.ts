import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { CaptchaModule } from '../captcha/captcha.module.js';
import { FeedbackService } from './feedback.service.js';
import { FeedbackController, PublicFeedbackController } from './feedback.controller.js';

/** Guest feedback and complaints (Phase 6). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, CaptchaModule],
  controllers: [FeedbackController, PublicFeedbackController],
  providers: [FeedbackService],
})
export class FeedbackModule {}

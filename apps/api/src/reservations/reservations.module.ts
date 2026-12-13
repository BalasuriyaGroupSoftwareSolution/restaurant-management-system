import { Global, Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { CaptchaModule } from '../captcha/captcha.module.js';
import { ReservationsService } from './reservations.service.js';
import { PublicReservationsController, ReservationsController } from './reservations.controller.js';

/** Table bookings, the waiting list and the public booking page (Phase 2). Global so the till check-in can send today's bookings. */
@Global()
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, CaptchaModule],
  controllers: [ReservationsController, PublicReservationsController],
  providers: [ReservationsService],
  exports: [ReservationsService],
})
export class ReservationsModule {}

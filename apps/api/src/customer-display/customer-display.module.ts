import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CustomerDisplayController, TillCustomerDisplayController } from './customer-display.controller.js';
import { CustomerDisplayService } from './customer-display.service.js';

/** A till's customer display on another phone or tablet. */
@Module({
  imports: [TenancyModule],
  controllers: [TillCustomerDisplayController, CustomerDisplayController],
  providers: [CustomerDisplayService],
})
export class CustomerDisplayModule {}

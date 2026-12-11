import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { CustomersService } from './customers.service.js';
import { CustomersController } from './customers.controller.js';
import { CustomerIntelligenceService } from './customer-intelligence.service.js';
import { CustomerSegmentsController } from './customer-segments.controller.js';

/** Customer management, customer intelligence and (later stages) segments and offers. */
@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [CustomersController, CustomerSegmentsController],
  providers: [CustomersService, CustomerIntelligenceService],
  exports: [CustomersService, CustomerIntelligenceService],
})
export class CustomersModule {}

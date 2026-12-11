import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { CustomersService } from './customers.service.js';
import { CustomersController } from './customers.controller.js';

/** Customer management, customer intelligence and (later stages) segments and offers. */
@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [CustomersController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}

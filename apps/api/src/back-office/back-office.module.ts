import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { BACK_OFFICE_ENTITIES } from './entities/index.js';
import { StockService } from './stock.service.js';
import { ReportsService } from './reports.service.js';
import { ReportsController, StockController } from './back-office.controller.js';

/** Back office (Stage 11): sales reports, stock, recipes and stock counts. */
@Module({
  imports: [TenancyModule, TypeOrmModule.forFeature(BACK_OFFICE_ENTITIES)],
  controllers: [ReportsController, StockController],
  providers: [StockService, ReportsService],
  exports: [StockService],
})
export class BackOfficeModule {}

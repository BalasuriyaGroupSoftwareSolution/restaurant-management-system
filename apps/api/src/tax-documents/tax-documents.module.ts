import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TaxProfileEntity } from '../tenancy/entities/tax-profile.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { TAX_DOCUMENT_ENTITIES } from './entities/index.js';
import { COUNTRY_FILING, countryFilingFromEnv } from './filing.js';
import { FilingService } from './filing.service.js';
import { TaxDocumentService } from './tax-document.service.js';
import { BranchTaxDocumentsController, TaxDocumentsController, TillDocumentsController } from './tax-documents.controller.js';

/** VAT tax invoices, credit notes and commercial invoices issued in the cloud, and their filing with the tax authority (Stage 10). */
@Module({
  imports: [TenancyModule, TypeOrmModule.forFeature([...TAX_DOCUMENT_ENTITIES, SalesOrderEntity, TenantEntity, BranchEntity, TaxProfileEntity])],
  controllers: [TillDocumentsController, BranchTaxDocumentsController, TaxDocumentsController],
  providers: [{ provide: COUNTRY_FILING, useFactory: () => countryFilingFromEnv() }, FilingService, TaxDocumentService],
  exports: [TaxDocumentService, FilingService, COUNTRY_FILING],
})
export class TaxDocumentsModule {}

import { Throttle } from '@nestjs/throttler';
import { ActorThrottlerGuard, RATE_LIMITS } from '../common/throttle/actor-throttler.guard.js';
import { BadRequestException, Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { BRANCH_MANAGER_ROLES, FilingStatus, SETUP_ROLES } from '@dineflow/shared-types';
import { Public } from '../auth/decorators/public.decorator.js';
import { DeviceAuthGuard } from '../tenancy/terminals/device-auth.guard.js';
import { CurrentTerminal } from '../tenancy/terminals/current-terminal.decorator.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { TenantScoped } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TaxDocumentService } from './tax-document.service.js';
import { FilingService } from './filing.service.js';
import { CreditNoteDto, FiledManuallyDto, InvoiceRequestDto } from './tax-documents.dto.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A till fetches the tax invoice the cloud issued for its sale, to print it. */
@Controller('sync/documents')
export class TillDocumentsController {
  constructor(private readonly docs: TaxDocumentService) {}

  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @Get()
  forOrder(@CurrentTerminal() terminal: TerminalEntity, @Query('posOrderId') posOrderId?: string) {
    if (!posOrderId || posOrderId.length > 36) throw new BadRequestException('posOrderId is required');
    return this.docs.forTill(terminal, posOrderId);
  }
}

/** Tax documents of a branch, and invoice requests waiting to be issued. */
@Controller('branches/:branchId')
export class BranchTaxDocumentsController {
  constructor(private readonly docs: TaxDocumentService) {}

  @Get('tax-documents')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  list(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from?: string, @Query('to') to?: string) {
    if (!from || !to || !DAY.test(from) || !DAY.test(to)) throw new BadRequestException('from and to must be YYYY-MM-DD');
    return this.docs.list(ctx, branchId, from, to);
  }

  @Get('invoice-requests')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  requests(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.docs.openRequests(ctx, branchId);
  }

  /** A customer asks for an invoice for a paid sale after leaving (within the legal time limit). */
  @Post('orders/:posOrderId/invoice-request')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  request(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Param('posOrderId') posOrderId: string, @Body() dto: InvoiceRequestDto) {
    return this.docs.requestFromDashboard(ctx, branchId, posOrderId, dto);
  }
}

@Controller()
export class TaxDocumentsController {
  constructor(
    private readonly docs: TaxDocumentService,
    private readonly filing: FilingService,
  ) {}

  @Get('tax-documents/:id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  view(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.docs.view(ctx, id);
  }

  /** Cancels a whole tax invoice. Issued documents are never edited. */
  @Post('tax-documents/:id/credit-note')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  creditNote(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: CreditNoteDto) {
    return this.docs.creditNote(ctx, id, dto.reason);
  }

  @Post('invoice-requests/:id/retry')
  @HttpCode(200)
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  retry(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.docs.retryRequest(ctx, id);
  }

  @Get('tax-filing/summary')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  summary(@CurrentTenant() ctx: TenantContext) {
    return this.filing.summary(ctx);
  }

  @Get('tax-filing/exceptions')
  @TenantScoped(...SETUP_ROLES)
  exceptions(@CurrentTenant() ctx: TenantContext) {
    return this.filing.exceptions(ctx);
  }

  /** Documents for manual filing, in DineFlow's own CSV layout (not IRD's template). */
  @Get('tax-filing/export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="dineflow-filing-export.csv"')
  @TenantScoped(...SETUP_ROLES)
  export(@CurrentTenant() ctx: TenantContext, @Query('status') status = FilingStatus.Pending) {
    if (status !== FilingStatus.Pending && status !== FilingStatus.Rejected) throw new BadRequestException('status must be PENDING or REJECTED');
    return this.filing.exportCsv(ctx, status);
  }

  @Post('tax-filing/filed-manually')
  @HttpCode(200)
  @TenantScoped(...SETUP_ROLES)
  filedManually(@CurrentTenant() ctx: TenantContext, @Body() dto: FiledManuallyDto) {
    return this.filing.markFiledManually(ctx, dto.documentIds, dto.reference, dto.note ?? '');
  }

  /** Sends due documents now instead of waiting for the next minute. */
  @Post('tax-filing/send-now')
  @HttpCode(200)
  @TenantScoped(...SETUP_ROLES)
  async sendNow(@CurrentTenant() ctx: TenantContext) {
    await this.filing.sendDue(ctx.tenantId);
    return this.filing.summary(ctx);
  }
}

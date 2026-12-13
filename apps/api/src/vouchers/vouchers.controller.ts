import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard, RATE_LIMITS } from '../common/throttle/actor-throttler.guard.js';
import { DeviceAuthGuard, DeviceWrite } from '../tenancy/terminals/device-auth.guard.js';
import { CurrentTerminal } from '../tenancy/terminals/current-terminal.decorator.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { VouchersService } from './vouchers.service.js';
import { VoucherRedemptionService } from './voucher-redemption.service.js';
import { VoucherSalesService } from './voucher-sales.service.js';
import { AdjustDto, BulkCancelDto, CampaignDto, CampaignStatusDto, GenerateDto, IssueDto, PrintDto, ReasonDto, ResolveDto, TillReleaseDto, TillReserveDto, TillSaleVoidDto, TillSellDto, TillVoucherDto } from './vouchers.dto.js';

const BASIC = [FeatureKey.VOUCHER_BASIC];
const int = (v: string | undefined) => (v === undefined || v === '' ? undefined : Number.parseInt(v, 10));

/** Back office: campaigns, vouchers, exports and flagged redemptions. Needs the voucher module on the plan. */
@Controller('vouchers')
export class VouchersController {
  constructor(
    private readonly vouchers: VouchersService,
    private readonly redemptions: VoucherRedemptionService,
  ) {}

  @Get('campaigns')
  @TenantFeature(BASIC, Permission.VOUCHER_VIEW)
  campaigns(@CurrentTenant() ctx: TenantContext, @Query('status') status?: string, @Query('purpose') purpose?: string, @Query('agreementId') agreementId?: string, @Query('includeArchived') includeArchived?: string) {
    return this.vouchers.listCampaigns(ctx, { status, purpose, agreementId, includeArchived: includeArchived === 'true' });
  }

  @Get('campaigns/:id')
  @TenantFeature(BASIC, Permission.VOUCHER_VIEW)
  campaign(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.vouchers.getCampaign(ctx, id);
  }

  @Post('campaigns')
  @TenantFeature(BASIC, Permission.VOUCHER_MANAGE)
  createCampaign(@CurrentTenant() ctx: TenantContext, @Body() dto: CampaignDto) {
    return this.vouchers.createCampaign(ctx, dto);
  }

  @Put('campaigns/:id')
  @TenantFeature(BASIC, Permission.VOUCHER_MANAGE)
  updateCampaign(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: CampaignDto) {
    return this.vouchers.updateCampaign(ctx, id, dto);
  }

  @Post('campaigns/:id/status')
  @HttpCode(200)
  @TenantFeature(BASIC, Permission.VOUCHER_MANAGE)
  setStatus(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: CampaignStatusDto) {
    return this.vouchers.setCampaignStatus(ctx, id, dto.status);
  }

  @Post('campaigns/:id/archive')
  @HttpCode(200)
  @TenantFeature(BASIC, Permission.VOUCHER_MANAGE)
  archive(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.vouchers.archiveCampaign(ctx, id);
  }

  @Post('campaigns/:id/issue')
  @TenantFeature(BASIC, Permission.VOUCHER_MANAGE)
  issue(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: IssueDto) {
    return this.vouchers.issue(ctx, id, dto);
  }

  @Post('campaigns/:id/generate')
  @TenantFeature([FeatureKey.VOUCHER_BASIC, FeatureKey.VOUCHER_BULK_GENERATION], Permission.VOUCHER_BULK_GENERATE)
  generate(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: GenerateDto) {
    return this.vouchers.generate(ctx, id, dto);
  }

  @Get('export.csv')
  @TenantFeature([FeatureKey.VOUCHER_BASIC, FeatureKey.VOUCHER_EXPORT], Permission.VOUCHER_EXPORT)
  async export(@CurrentTenant() ctx: TenantContext, @Query('campaignId') campaignId: string | undefined, @Query('batchId') batchId: string | undefined, @Res() res: Response) {
    const { filename, body } = await this.vouchers.exportCsv(ctx, { campaignId, batchId });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(body);
  }

  /** Data for the printable sheet (codes, QR payloads). Logged like an export. */
  @Post('print')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @TenantFeature([FeatureKey.VOUCHER_BASIC, FeatureKey.VOUCHER_EXPORT], Permission.VOUCHER_EXPORT)
  print(@CurrentTenant() ctx: TenantContext, @Body() dto: PrintDto) {
    return this.vouchers.forPrint(ctx, dto);
  }

  @Get('redemptions')
  @TenantFeature(BASIC, Permission.VOUCHER_VIEW)
  listRedemptions(
    @CurrentTenant() ctx: TenantContext,
    @Query('status') status?: string,
    @Query('campaignId') campaignId?: string,
    @Query('voucherId') voucherId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.redemptions.listRedemptions(ctx, { status, campaignId, voucherId, from, to, limit: int(limit), offset: int(offset) });
  }

  @Post('redemptions/:id/resolve')
  @HttpCode(200)
  @TenantFeature(BASIC, Permission.VOUCHER_OVERRIDE)
  resolve(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ResolveDto) {
    return this.redemptions.resolve(ctx, id, dto.resolution, dto.note);
  }

  @Post('bulk-cancel')
  @HttpCode(200)
  @TenantFeature(BASIC, Permission.VOUCHER_CANCEL)
  bulkCancel(@CurrentTenant() ctx: TenantContext, @Body() dto: BulkCancelDto) {
    return this.vouchers.bulkCancel(ctx, dto);
  }

  @Get()
  @TenantFeature(BASIC, Permission.VOUCHER_VIEW)
  list(
    @CurrentTenant() ctx: TenantContext,
    @Query('campaignId') campaignId?: string,
    @Query('batchId') batchId?: string,
    @Query('status') status?: string,
    @Query('code') code?: string,
    @Query('customerId') customerId?: string,
    @Query('employeeId') employeeId?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.vouchers.list(ctx, { campaignId, batchId, status, code, customerId, employeeId, search, limit: int(limit), offset: int(offset) });
  }

  @Get(':id')
  @TenantFeature(BASIC, Permission.VOUCHER_VIEW)
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.vouchers.get(ctx, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @TenantFeature(BASIC, Permission.VOUCHER_CANCEL)
  cancel(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.vouchers.cancel(ctx, id, dto.reason);
  }

  @Post(':id/adjust')
  @HttpCode(200)
  @TenantFeature(BASIC, Permission.VOUCHER_OVERRIDE)
  adjust(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AdjustDto) {
    return this.vouchers.adjust(ctx, id, dto.balanceMinor, dto.reason);
  }
}

/** Paired tills: online check and hold, and the offline cache. Device credentials, no user login. */
@Controller('sync/vouchers')
export class TillVouchersController {
  constructor(
    private readonly redemptions: VoucherRedemptionService,
    private readonly sales: VoucherSalesService,
  ) {}

  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillSync)
  @Get()
  async feed(@CurrentTerminal() terminal: TerminalEntity) {
    const feed = await this.redemptions.tillFeed(terminal);
    return { ...feed, saleCampaigns: feed.enabled ? await this.sales.saleCampaigns(terminal) : [] };
  }

  /** Sell a gift voucher on the till (online only). Sending the same saleId again returns the same voucher. */
  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @DeviceWrite()
  @Post('sell')
  @HttpCode(200)
  sell(@CurrentTerminal() terminal: TerminalEntity, @Body() dto: TillSellDto) {
    return this.sales.sell(terminal, dto);
  }

  /** Take back a sale while the voucher is untouched. */
  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @DeviceWrite()
  @Post('sales/:saleId/void')
  @HttpCode(200)
  voidSale(@CurrentTerminal() terminal: TerminalEntity, @Param('saleId') saleId: string, @Body() dto: TillSaleVoidDto) {
    return this.sales.voidSale(terminal, saleId, dto.reason, dto.staffMemberId);
  }

  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @Post('lookup')
  @HttpCode(200)
  lookup(@CurrentTerminal() terminal: TerminalEntity, @Body() dto: TillVoucherDto) {
    return this.redemptions.lookup(terminal, dto);
  }

  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @DeviceWrite()
  @Post('reserve')
  @HttpCode(200)
  reserve(@CurrentTerminal() terminal: TerminalEntity, @Body() dto: TillReserveDto) {
    return this.redemptions.reserve(terminal, dto);
  }

  @Public()
  @UseGuards(DeviceAuthGuard, ActorThrottlerGuard)
  @Throttle(RATE_LIMITS.tillRead)
  @DeviceWrite()
  @Post('release')
  @HttpCode(200)
  release(@CurrentTerminal() terminal: TerminalEntity, @Body() dto: TillReleaseDto) {
    return this.redemptions.release(terminal, dto.idempotencyKey);
  }
}

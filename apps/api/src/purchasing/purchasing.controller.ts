import { applyDecorators, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { BRANCH_MANAGER_ROLES, FeatureKey, StaffRole } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { PurchasingService } from './purchasing.service.js';

/** Managers (as for stock), with the purchasing module. */
const Buyers = (...extra: StaffRole[]) =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES, ...extra]), SetMetadata(REQUIRED_FEATURES_KEY, [FeatureKey.PURCHASING_BASIC]), UseGuards(TenantContextGuard, FeatureGuard));

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export class SupplierDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsString() @MaxLength(120) contactName?: string | null;
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(254) email?: string | null;
  @IsOptional() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @IsString() @MaxLength(40) taxNumber?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermsDays?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
}

export class OrderLineDto {
  @Matches(ID) stockItemId!: string;
  @IsNumber() @Min(0.001) quantity!: number;
  @IsInt() @Min(0) unitCostMinor!: number;
}

export class OrderDto {
  @IsOptional() @Matches(ID) supplierId?: string;
  @IsOptional() @IsString() expectedOn?: string | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OrderLineDto) lines?: OrderLineDto[];
}

export class ReceiveLineDto {
  @Matches(ID) lineId!: string;
  @IsNumber() @Min(0.001) quantity!: number;
  @IsOptional() @IsInt() @Min(0) unitCostMinor?: number;
}

export class ReceiveDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ReceiveLineDto) lines!: ReceiveLineDto[];
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

export class ReasonDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class PaymentDto {
  @IsInt() amountMinor!: number;
  @Matches(DATE) paidOn!: string;
  @IsIn(['CASH', 'BANK', 'CARD', 'CHEQUE', 'OTHER']) method!: 'CASH' | 'BANK' | 'CARD' | 'CHEQUE' | 'OTHER';
  @IsOptional() @IsString() @MaxLength(80) reference?: string | null;
}

/** Suppliers, purchase orders, goods received and supplier payments (purchasing module). */
@Controller()
export class PurchasingController {
  constructor(private readonly purchasing: PurchasingService) {}

  @Get('suppliers')
  @Buyers(StaffRole.ACCOUNTANT)
  suppliers(@CurrentTenant() ctx: TenantContext) {
    return this.purchasing.suppliers(ctx);
  }

  @Post('suppliers')
  @Buyers()
  createSupplier(@CurrentTenant() ctx: TenantContext, @Body() dto: SupplierDto) {
    return this.purchasing.createSupplier(ctx, dto);
  }

  @Patch('suppliers/:id')
  @Buyers()
  updateSupplier(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: SupplierDto) {
    return this.purchasing.updateSupplier(ctx, id, dto);
  }

  @Delete('suppliers/:id')
  @HttpCode(204)
  @Buyers()
  async archiveSupplier(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.purchasing.archiveSupplier(ctx, id);
  }

  @Get('suppliers/:id/payments')
  @Buyers(StaffRole.ACCOUNTANT)
  payments(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.purchasing.payments(ctx, id);
  }

  @Post('suppliers/:id/payments')
  @Buyers(StaffRole.ACCOUNTANT)
  pay(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: PaymentDto) {
    return this.purchasing.recordPayment(ctx, id, dto);
  }

  @Get('branches/:branchId/purchase-orders')
  @Buyers(StaffRole.ACCOUNTANT)
  orders(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('status') status?: string) {
    return this.purchasing.listOrders(ctx, branchId, status && ['DRAFT', 'SENT', 'PARTLY_RECEIVED', 'RECEIVED', 'CANCELLED'].includes(status) ? status : undefined);
  }

  @Post('branches/:branchId/purchase-orders')
  @Buyers()
  createOrder(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: OrderDto) {
    return this.purchasing.createOrder(ctx, branchId, dto);
  }

  @Get('branches/:branchId/reorder-suggestions')
  @Buyers()
  suggestions(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.purchasing.suggestions(ctx, branchId);
  }

  @Get('purchase-orders/:id')
  @Buyers(StaffRole.ACCOUNTANT)
  order(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.purchasing.getOrder(ctx, id);
  }

  @Patch('purchase-orders/:id')
  @Buyers()
  updateOrder(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: OrderDto) {
    return this.purchasing.updateOrder(ctx, id, dto);
  }

  @Post('purchase-orders/:id/send')
  @Buyers()
  send(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.purchasing.sendOrder(ctx, id);
  }

  @Post('purchase-orders/:id/receive')
  @Buyers()
  receive(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReceiveDto) {
    return this.purchasing.receive(ctx, id, dto);
  }

  @Post('purchase-orders/:id/cancel')
  @Buyers()
  cancel(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.purchasing.cancelOrder(ctx, id, dto.reason);
  }

  @Post('purchase-orders/:id/close')
  @Buyers()
  close(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.purchasing.closeOrder(ctx, id, dto.reason);
  }

  @Get('reports/purchases')
  @Buyers(StaffRole.ACCOUNTANT)
  report(@CurrentTenant() ctx: TenantContext, @Query('from') from: string, @Query('to') to: string, @Query('branchId') branchId?: string) {
    return this.purchasing.purchasesReport(ctx, from, to, branchId || undefined);
  }
}

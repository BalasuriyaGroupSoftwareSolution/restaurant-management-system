import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature, TenantFeatureAny } from '../entitlements/feature.guard.js';
import { CorporateService } from './corporate.service.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_MAX = 1_000_000_000_00;
const CORP = [FeatureKey.VOUCHER_BASIC, FeatureKey.VOUCHER_CORPORATE];

export class AccountDto {
  @IsString() @MinLength(2) @MaxLength(160) name!: string;
  @IsOptional() @IsString() @MaxLength(120) contactName?: string | null;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string | null;
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(300) address?: string | null;
  @IsOptional() @IsString() @MaxLength(20) tin?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(MONEY_MAX) creditLimitMinor?: number | null;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
}

export class StatusDto {
  @IsIn(['ACTIVE', 'INACTIVE']) status!: 'ACTIVE' | 'INACTIVE';
}

export class AgreementDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsIn(['PREPAID', 'POSTPAID', 'MONTHLY_ALLOWANCE', 'EMPLOYEE_ALLOCATION']) model!: 'PREPAID' | 'POSTPAID' | 'MONTHLY_ALLOWANCE' | 'EMPLOYEE_ALLOCATION';
  @IsOptional() @Matches(DATE) startsOn?: string | null;
  @IsOptional() @Matches(DATE) endsOn?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) branchIds?: string[];
  @IsOptional() @IsIn(['REDEEMED_AMOUNT', 'FACE_VALUE']) billingBasis?: 'REDEEMED_AMOUNT' | 'FACE_VALUE';
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermsDays?: number;
  @IsOptional() @IsIn(['KEEP_LIABILITY', 'REFUND_COMPANY', 'RELEASE_TO_INCOME']) unusedValuePolicy?: 'KEEP_LIABILITY' | 'REFUND_COMPANY' | 'RELEASE_TO_INCOME';
  @IsOptional() @IsInt() @Min(1) @Max(MONEY_MAX) allowanceMinor?: number | null;
  @IsOptional() @IsBoolean() allowanceCarryOver?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(MONEY_MAX) creditLimitMinor?: number | null;
  @IsOptional() @IsString() @MaxLength(1000) accountingNote?: string | null;
}

export class AgreementStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED', 'ENDED']) status!: 'ACTIVE' | 'SUSPENDED' | 'ENDED';
  @IsOptional() @IsString() @MaxLength(300) reason?: string | null;
}

export class ReviewDto {
  @IsOptional() @IsString() @MaxLength(1000) accountingNote?: string | null;
}

export class TransactionDto {
  @IsIn(['DEPOSIT', 'REFUND', 'ADJUSTMENT', 'RELEASE']) type!: 'DEPOSIT' | 'REFUND' | 'ADJUSTMENT' | 'RELEASE';
  @IsInt() @Min(1) @Max(MONEY_MAX) amountMinor!: number;
  /** ADJUSTMENT only: take money off instead of adding it. */
  @IsOptional() @IsBoolean() negative?: boolean;
  @IsOptional() @Matches(DATE) occurredOn?: string | null;
  @IsOptional() @IsString() @MaxLength(80) reference?: string | null;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

export class EmployeeDto {
  @IsString() @MinLength(1) @MaxLength(40) employeeRef!: string;
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string | null;
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
}

export class ImportDto {
  @IsString() @MaxLength(2_000_000) csv!: string;
}

export class MonthlyRunDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) period!: string;
  @IsString() @MaxLength(12) campaignId!: string;
}

export class AllocateDto {
  @IsString() @MaxLength(12) campaignId!: string;
  @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) employeeIds!: string[];
  @Type(() => Number) @IsInt() @Min(1) @Max(MONEY_MAX) amountMinor!: number;
  @IsOptional() @Matches(DATE) expiresOn?: string | null;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

export class DraftSettlementDto {
  @Matches(DATE) periodFrom!: string;
  @Matches(DATE) periodTo!: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

export class PaidDto {
  @IsOptional() @Matches(DATE) paidOn?: string | null;
  @IsOptional() @IsString() @MaxLength(80) reference?: string | null;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

export class VoidDto {
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

/** Corporate benefits: companies, agreements, employees, allowances (corporate.manage) and settlements (corporate.settle). */
@Controller('corporate')
export class CorporateController {
  constructor(private readonly corporate: CorporateService) {}

  /* accounts */
  @Get('accounts')
  @TenantFeatureAny(CORP, Permission.CORPORATE_MANAGE, Permission.CORPORATE_SETTLE)
  accounts(@CurrentTenant() ctx: TenantContext, @Query('status') status?: string, @Query('search') search?: string) {
    return this.corporate.listAccounts(ctx, { status, search });
  }

  @Post('accounts')
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  createAccount(@CurrentTenant() ctx: TenantContext, @Body() dto: AccountDto) {
    return this.corporate.createAccount(ctx, dto);
  }

  @Get('accounts/:id')
  @TenantFeatureAny(CORP, Permission.CORPORATE_MANAGE, Permission.CORPORATE_SETTLE)
  account(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.corporate.getAccount(ctx, id);
  }

  @Put('accounts/:id')
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  updateAccount(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AccountDto) {
    return this.corporate.updateAccount(ctx, id, dto);
  }

  @Post('accounts/:id/status')
  @HttpCode(200)
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  accountStatus(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: StatusDto) {
    return this.corporate.setAccountStatus(ctx, id, dto.status);
  }

  /* agreements */
  @Get('agreements')
  @TenantFeatureAny(CORP, Permission.CORPORATE_MANAGE, Permission.CORPORATE_SETTLE)
  agreements(@CurrentTenant() ctx: TenantContext, @Query('accountId') accountId?: string, @Query('status') status?: string) {
    return this.corporate.listAgreements(ctx, { accountId, status });
  }

  @Post('accounts/:id/agreements')
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  createAgreement(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AgreementDto) {
    return this.corporate.createAgreement(ctx, id, dto);
  }

  @Get('agreements/:id')
  @TenantFeatureAny(CORP, Permission.CORPORATE_MANAGE, Permission.CORPORATE_SETTLE)
  agreement(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.corporate.getAgreement(ctx, id);
  }

  @Put('agreements/:id')
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  updateAgreement(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AgreementDto) {
    return this.corporate.updateAgreement(ctx, id, dto);
  }

  @Post('agreements/:id/review-rules')
  @HttpCode(200)
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  review(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReviewDto) {
    return this.corporate.reviewRules(ctx, id, dto.accountingNote);
  }

  @Post('agreements/:id/status')
  @HttpCode(200)
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  agreementStatus(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AgreementStatusDto) {
    return this.corporate.setAgreementStatus(ctx, id, dto.status, dto.reason);
  }

  @Get('agreements/:id/summary')
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  summary(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.corporate.agreement(ctx, id).then(() => this.corporate.summary(ctx, id));
  }

  @Get('agreements/:id/transactions')
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  transactions(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.corporate.listTransactions(ctx, id);
  }

  @Post('agreements/:id/transactions')
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  addTransaction(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: TransactionDto) {
    return this.corporate.addTransaction(ctx, id, dto);
  }

  /* employees and allowances */
  @Get('accounts/:id/employees')
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  employees(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Query('status') status?: string, @Query('search') search?: string) {
    return this.corporate.listEmployees(ctx, id, { status, search });
  }

  @Post('accounts/:id/employees')
  @TenantFeature([...CORP, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION], Permission.CORPORATE_MANAGE)
  addEmployee(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: EmployeeDto) {
    return this.corporate.addEmployee(ctx, id, dto);
  }

  @Post('accounts/:id/employees/import')
  @HttpCode(200)
  @TenantFeature([...CORP, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION], Permission.CORPORATE_MANAGE)
  importEmployees(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ImportDto) {
    return this.corporate.importEmployees(ctx, id, dto.csv);
  }

  @Put('accounts/:id/employees/:employeeId')
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  updateEmployee(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Param('employeeId') employeeId: string, @Body() dto: EmployeeDto) {
    return this.corporate.updateEmployee(ctx, id, employeeId, dto);
  }

  @Post('accounts/:id/employees/:employeeId/erase')
  @HttpCode(200)
  @TenantFeature(CORP, Permission.CORPORATE_MANAGE)
  eraseEmployee(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Param('employeeId') employeeId: string) {
    return this.corporate.eraseEmployee(ctx, id, employeeId);
  }

  @Get('agreements/:id/allocations')
  @TenantFeatureAny(CORP, Permission.CORPORATE_MANAGE, Permission.CORPORATE_SETTLE)
  allocations(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Query('period') period?: string) {
    return this.corporate.listAllocations(ctx, id, period);
  }

  @Post('agreements/:id/allowance-runs')
  @HttpCode(200)
  @TenantFeature([...CORP, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION], Permission.CORPORATE_MANAGE)
  monthlyRun(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: MonthlyRunDto) {
    return this.corporate.runMonthlyAllowance(ctx, id, dto);
  }

  @Post('agreements/:id/allocations')
  @TenantFeature([...CORP, FeatureKey.VOUCHER_EMPLOYEE_ALLOCATION], Permission.CORPORATE_MANAGE)
  allocate(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AllocateDto) {
    return this.corporate.allocate(ctx, id, dto);
  }

  /* settlements */
  @Get('settlements')
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  settlements(@CurrentTenant() ctx: TenantContext, @Query('agreementId') agreementId?: string, @Query('status') status?: string) {
    return this.corporate.listSettlements(ctx, { agreementId, status });
  }

  @Post('agreements/:id/settlements')
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  draft(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: DraftSettlementDto) {
    return this.corporate.draftSettlement(ctx, id, dto);
  }

  @Get('settlements/:id')
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  settlement(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.corporate.getSettlement(ctx, id);
  }

  @Get('settlements/:id/export.csv')
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  async settlementCsv(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Res() res: Response) {
    const { filename, body } = await this.corporate.settlementCsv(ctx, id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
    res.send(body);
  }

  @Post('settlements/:id/issue')
  @HttpCode(200)
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  issue(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.corporate.issueSettlement(ctx, id);
  }

  @Post('settlements/:id/paid')
  @HttpCode(200)
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  paid(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: PaidDto) {
    return this.corporate.markSettlementPaid(ctx, id, dto);
  }

  @Post('settlements/:id/void')
  @HttpCode(200)
  @TenantFeature(CORP, Permission.CORPORATE_SETTLE)
  void(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: VoidDto) {
    return this.corporate.voidSettlement(ctx, id, dto.reason);
  }
}

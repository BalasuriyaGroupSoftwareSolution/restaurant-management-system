import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_MAX = 1_000_000_000_00;

export class CampaignDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string | null;
  @IsIn(['DISCOUNT', 'STORED_VALUE']) kind!: 'DISCOUNT' | 'STORED_VALUE';
  @IsOptional() @IsIn(['GENERAL', 'GIFT', 'PROMOTION', 'CORPORATE', 'EMPLOYEE']) purpose?: 'GENERAL' | 'GIFT' | 'PROMOTION' | 'CORPORATE' | 'EMPLOYEE';
  @IsOptional() @IsIn(['FREE', 'PREPAID', 'POSTPAID']) funding?: 'FREE' | 'PREPAID' | 'POSTPAID';
  @IsOptional() @IsString() @MaxLength(12) promotionId?: string | null;
  @IsOptional() @IsString() @MaxLength(12) agreementId?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(MONEY_MAX) faceValueMinor?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) branchIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) productIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) categoryIds?: string[];
  @IsOptional() @IsInt() @Min(0) @Max(MONEY_MAX) minBillMinor?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MONEY_MAX) maxPerVisitMinor?: number | null;
  @IsOptional() @IsBoolean() partialUse?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(1000) maxUses?: number | null;
  @IsOptional() @Matches(DATE) startsOn?: string | null;
  @IsOptional() @Matches(DATE) expiresOn?: string | null;
  @IsOptional() @IsIn(['ONLINE_ONLY', 'TERMINAL_LOCKED', 'LIMITED', 'TRUST']) offlinePolicy?: 'ONLINE_ONLY' | 'TERMINAL_LOCKED' | 'LIMITED' | 'TRUST';
  @IsOptional() @IsInt() @Min(0) @Max(MONEY_MAX) offlineLimitMinor?: number;
  @IsOptional() @IsIn(['REDEMPTION', 'SALE']) taxTiming?: 'REDEMPTION' | 'SALE';
  @IsOptional() @IsBoolean() reverseOnRefund?: boolean;
  @IsOptional() @Matches(/^[A-Za-z0-9]{2,8}$/) codePrefix?: string | null;
  @IsOptional() @IsBoolean() tillSale?: boolean;
}

export class CampaignStatusDto {
  @IsIn(['ACTIVE', 'PAUSED', 'ENDED']) status!: 'ACTIVE' | 'PAUSED' | 'ENDED';
}

export class IssueDto {
  @IsOptional() @IsInt() @Min(1) @Max(MONEY_MAX) valueMinor?: number | null;
  @IsOptional() @IsString() @MaxLength(12) customerId?: string | null;
  @IsOptional() @IsString() @MaxLength(12) employeeId?: string | null;
  @IsOptional() @IsString() @MaxLength(120) issuedTo?: string | null;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
  @IsOptional() @Matches(DATE) startsOn?: string | null;
  @IsOptional() @Matches(DATE) expiresOn?: string | null;
  @IsOptional() @IsString() @MaxLength(12) lockedTerminalId?: string | null;
}

export class GenerateDto extends IssueDto {
  @IsInt() @Min(1) @Max(20_000) count!: number;
  @IsOptional() @IsString() @MaxLength(300) label?: string | null;
}

export class ReasonDto {
  @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

export class BulkCancelDto extends ReasonDto {
  @IsOptional() @IsString() @MaxLength(12) campaignId?: string;
  @IsOptional() @IsString() @MaxLength(12) batchId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) ids?: string[];
  @IsOptional() @IsBoolean() includePartlyUsed?: boolean;
}

export class AdjustDto extends ReasonDto {
  @IsInt() @Min(0) @Max(MONEY_MAX) balanceMinor!: number;
}

export class ResolveDto {
  @IsIn(['ABSORBED', 'BILL_COMPANY', 'STAFF_FOLLOW_UP']) resolution!: 'ABSORBED' | 'BILL_COMPANY' | 'STAFF_FOLLOW_UP';
  @IsString() @MinLength(3) @MaxLength(300) note!: string;
}

export class PrintDto {
  @IsOptional() @IsString() @MaxLength(12) campaignId?: string;
  @IsOptional() @IsString() @MaxLength(12) batchId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) ids?: string[];
}

/* ---------------------------------- till ---------------------------------- */

export class BillLineDto {
  @IsString() @MaxLength(36) productId!: string;
  @IsOptional() @IsString() @MaxLength(36) categoryId!: string | null;
  @IsInt() amountMinor!: number;
}

export class OverrideDto {
  @IsString() @MaxLength(40) staffMemberId!: string;
  @IsString() @MinLength(3) @MaxLength(200) reason!: string;
}

export class TillVoucherDto {
  @IsString() @MinLength(1) @MaxLength(64) code!: string;
  @IsString() @MaxLength(40) posOrderId!: string;
  @IsInt() @Min(0) @Max(MONEY_MAX) billTotalMinor!: number;
  @IsInt() @Min(0) @Max(MONEY_MAX) dueMinor!: number;
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => BillLineDto) lines!: BillLineDto[];
  @IsOptional() @IsString() @MaxLength(36) customerId?: string | null;
  @IsOptional() @ValidateNested() @Type(() => OverrideDto) override?: OverrideDto | null;
}

export class TillReserveDto extends TillVoucherDto {
  @IsInt() @Min(0) @Max(MONEY_MAX) amountMinor!: number;
  @IsString() @MinLength(8) @MaxLength(80) idempotencyKey!: string;
}

export class TillReleaseDto {
  @IsString() @MinLength(8) @MaxLength(80) idempotencyKey!: string;
}

/** A gift voucher sold on a till. saleId is the till's own id: sending it again gives the same voucher. */
export class TillSellDto {
  @IsString() @MinLength(8) @MaxLength(40) saleId!: string;
  @IsString() @MaxLength(12) campaignId!: string;
  @IsInt() @Min(1) @Max(MONEY_MAX) amountMinor!: number;
  @IsIn(['CASH', 'CARD']) method!: 'CASH' | 'CARD';
  @IsOptional() @IsString() @MaxLength(40) staffMemberId?: string | null;
  @IsOptional() @IsString() @MaxLength(40) shiftId?: string | null;
  @IsOptional() @IsString() @MaxLength(120) issuedTo?: string | null;
  @IsOptional() @IsString() @MaxLength(40) soldAt?: string;
}

export class TillSaleVoidDto {
  @IsString() @MinLength(3) @MaxLength(200) reason!: string;
  @IsOptional() @IsString() @MaxLength(40) staffMemberId?: string | null;
}

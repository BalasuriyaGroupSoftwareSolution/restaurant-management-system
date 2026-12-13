import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { BillingPeriod, PlatformRole, SubscriptionPaymentMethod, SubscriptionStatus } from '@dineflow/shared-types';
import { CreateTenantDto } from '../tenancy/tenants/tenant.dto.js';

/** Every change needs a reason; it goes in the subscription log. */
export class ReasonDto {
  @IsString()
  @Length(3, 400)
  reason!: string;
}

export class ListTenantsQuery {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsIn(Object.values(SubscriptionStatus))
  status?: SubscriptionStatus;
}

/** Platform > New restaurant: the owner must already have a DineFlow account (signed up on the website). */
export class PlatformCreateTenantDto extends CreateTenantDto {
  @IsEmail()
  ownerEmail!: string;

  @IsString()
  @Length(1, 24)
  planCode!: string;

  /** Trial length in days. 0 = no trial: record the first payment straight away. */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  trialDays!: number;
}

export class ChangePlanDto extends ReasonDto {
  @IsString()
  @Length(1, 24)
  planCode!: string;

  @IsIn(Object.values(BillingPeriod))
  billingPeriod!: BillingPeriod;
}

export class RecordPaymentDto {
  /** Minor units: LKR 4,900.00 = 490000. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amountMinor!: number;

  /** The day the money arrived, YYYY-MM-DD. */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'paidOn must be a date like 2026-12-10' })
  paidOn!: string;

  @IsIn(Object.values(SubscriptionPaymentMethod))
  method!: SubscriptionPaymentMethod;

  /** How many billing periods (months or years) this pays for. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  periods!: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;

  /** Balasuriya Group's own invoice number for this payment, from its accounting system. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  vendorInvoiceNo?: string;

  /** Optional subscription_invoice ID settled by this payment. */
  @IsOptional()
  @IsString()
  @Length(1, 24)
  invoiceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  note?: string;
}

export class IssueInvoiceDto {
  /** Minor units: LKR 4,900.00 = 490000. Defaults to plan price * periods if omitted. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amountMinor?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  periods!: number;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dueDate must be a date like 2026-12-17' })
  dueDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  vendorInvoiceNo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  note?: string;
}

export class CreatePosReleaseDto {
  @Matches(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, { message: 'version must be valid semver like 0.2.0' })
  version!: string;

  @IsOptional()
  @IsString()
  @Length(2, 24)
  channel?: string;

  @IsString()
  @Length(3, 160)
  fileName!: string;

  @Matches(/^https?:\/\/.+/, { message: 'downloadUrl must be an http(s) URL' })
  @MaxLength(500)
  downloadUrl!: string;

  @IsString()
  @Length(16, 128)
  sha512!: string;

  @IsOptional()
  @Matches(/^[a-fA-F0-9]{64}$/, { message: 'sha256 must be 64 hex characters' })
  sha256?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  releaseNotes?: string;

  @IsOptional()
  @IsBoolean()
  mandatory?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  rolloutPercent?: number;
}

export class UpdatePosReleaseDto {
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  rolloutPercent?: number;

  @IsOptional()
  @IsBoolean()
  mandatory?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  releaseNotes?: string;
}

export class PlanDto {
  @Matches(/^[A-Z][A-Z0-9_]{1,23}$/, { message: 'code must be 2-24 capital letters, digits or _, e.g. STARTER' })
  code!: string;

  @IsString()
  @Length(2, 60)
  name!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  monthlyPriceMinor!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  yearlyPriceMinor!: number;

  /** null = no limit. */
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxBranches!: number | null;

  /** null = no limit. */
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxTerminals!: number | null;

  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  features!: string[];

  @IsBoolean()
  active!: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder!: number;
}

export class AddPlatformAdminDto {
  @IsEmail()
  email!: string;

  @IsIn(Object.values(PlatformRole))
  role!: PlatformRole;
}

export class UpdatePlatformAdminDto {
  @IsOptional()
  @IsIn(Object.values(PlatformRole))
  role?: PlatformRole;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class RunDailyCheckDto {
  /** Only for testing: pretend it is this moment (ISO date-time). Refused in production. */
  @IsOptional()
  @IsDateString()
  now?: string;
}

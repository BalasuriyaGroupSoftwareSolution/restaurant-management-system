import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { FeatureRequestStatus, TenantFeatureSource, TenantFeatureStatus, type FeatureLimits } from '@dineflow/shared-types';

const KEY = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export class FeatureDto {
  @Matches(KEY, { message: 'key: lower-case words joined by dots, e.g. voucher.bulk_generation' })
  @MaxLength(60)
  key!: string;

  @IsString()
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @IsOptional()
  @IsBoolean()
  addonAvailable?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  addonMonthlyMinor?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  trialDays?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @Matches(/^[a-zA-Z][a-zA-Z0-9]{0,39}$/, { each: true })
  limitKeys?: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class PlanFeatureItemDto {
  @Matches(KEY)
  key!: string;

  @IsOptional()
  @IsObject()
  limits?: FeatureLimits;
}

export class SetPlanFeaturesDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PlanFeatureItemDto)
  features!: PlanFeatureItemDto[];
}

export class FeatureRequestDto {
  @Matches(KEY)
  featureKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class DecideRequestDto {
  @IsBoolean()
  approve!: boolean;

  /** Approve without switching on yet (status APPROVED). Default: switch on. */
  @IsOptional()
  @IsBoolean()
  activate?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  trialDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceMinor?: number | null;

  @IsOptional()
  @IsObject()
  limits?: FeatureLimits;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class ChangeTenantFeatureDto {
  @IsIn(Object.values(TenantFeatureStatus))
  status!: TenantFeatureStatus;

  @IsOptional()
  @IsIn(Object.values(TenantFeatureSource))
  source?: TenantFeatureSource;

  @IsOptional()
  @IsISO8601()
  endsAt?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  trialDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceMinor?: number | null;

  @IsOptional()
  @IsObject()
  limits?: FeatureLimits;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  note?: string | null;
}

export class ListRequestsQuery {
  @IsOptional()
  @IsIn(Object.values(FeatureRequestStatus))
  status?: FeatureRequestStatus;
}

export class UsageQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  period?: string;
}

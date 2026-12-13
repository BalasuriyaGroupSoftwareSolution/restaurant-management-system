import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { PROMOTION_TYPES, PromotionStatus, StackingPolicy, type PromotionReward, type PromotionType } from '@dineflow/promotion-core';

const ID = /^[A-Za-z0-9_-]{1,12}$/;

/**
 * A promotion as the back office sends it. Simple fields are checked here; the
 * reward (items, amounts, free items) and the rule as a whole are checked by
 * the promotion engine's own `promotionProblems`, so the form and the cloud
 * give the same messages.
 */
export class PromotionInputDto {
  @IsString()
  @Length(1, 120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsIn(PROMOTION_TYPES)
  type!: PromotionType;

  @IsInt()
  @Min(0)
  @Max(1000)
  priority!: number;

  @IsIn(Object.values(StackingPolicy))
  stacking!: StackingPolicy;

  @IsArray()
  @ArrayMaxSize(200)
  @Matches(ID, { each: true })
  branchIds!: string[];

  @IsOptional()
  @IsISO8601({ strict: true })
  @Length(10, 10)
  startsOn?: string | null;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Length(10, 10)
  endsOn?: string | null;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTime?: string | null;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  endTime?: string | null;

  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  days!: number[];

  @IsOptional()
  @IsInt()
  @Min(0)
  minOrderMinor?: number | null;

  @IsArray()
  @ArrayMaxSize(500)
  @Matches(ID, { each: true })
  customerIds!: string[];

  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 40, { each: true })
  segments!: string[];

  @IsBoolean()
  firstPurchaseOnly!: boolean;

  @IsBoolean()
  loyaltyMembersOnly!: boolean;

  /** Tier benefits: only customers in these loyalty tiers. Missing = any. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 24, { each: true })
  loyaltyTiers?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(32)
  couponCode?: string | null;

  /** Needs one of its own issued codes (Promotions, Coupons) instead of one shared code. */
  @IsOptional()
  @IsBoolean()
  uniqueCoupons?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxRedemptions?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxPerCustomer?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  budgetMinor?: number | null;

  @IsObject()
  reward!: PromotionReward;
}

export class ListPromotionsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** EXPIRED: active or paused, but past its end date. */
  @IsOptional()
  @IsIn([...Object.values(PromotionStatus), 'EXPIRED', 'ARCHIVED', 'ALL'])
  status?: PromotionStatus | 'EXPIRED' | 'ARCHIVED' | 'ALL';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class RejectPromotionDto {
  @IsString()
  @Length(1, 300)
  reason!: string;
}

export class PreviewLineDto {
  @Matches(ID)
  productId!: string;

  @IsOptional()
  @Matches(ID)
  variantId?: string | null;

  @IsInt()
  @Min(1)
  @Max(999)
  quantity!: number;
}

/** Try a promotion on a sample order before switching it on. */
export class PreviewPromotionDto {
  @ValidateNested()
  @Type(() => PromotionInputDto)
  promotion!: PromotionInputDto;

  /** The saved promotion being edited, if any (so "with active promotions" does not count it twice). */
  @IsOptional()
  @Matches(ID)
  promotionId?: string;

  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PreviewLineDto)
  lines!: PreviewLineDto[];

  /** Branch whose prices to use. Default: the first branch. */
  @IsOptional()
  @Matches(ID)
  branchId?: string;

  /** When the sample order is taken (default now). */
  @IsOptional()
  @IsISO8601()
  at?: string;

  @IsOptional()
  @Matches(ID)
  customerId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  couponCodes?: string[];

  /** Also apply the promotions that are switched on now, to see how they combine. */
  @IsOptional()
  @IsBoolean()
  withActive?: boolean;
}

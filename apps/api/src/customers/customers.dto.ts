import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, Max, MaxLength, Min, ValidateIf, Matches } from 'class-validator';
import { ContactChannel, CustomerStatus } from '@dineflow/shared-types';

export const CUSTOMER_SORTS = ['name', 'code', 'createdAt', 'lastPurchaseAt', 'totalSpendMinor', 'orders'] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

export class ListCustomersQueryDto {
  /** Part of a name, phone number, e-mail or customer code. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn([...Object.values(CustomerStatus), 'ALL'])
  status?: CustomerStatus | 'ALL';

  /** Only customers with at least this many paid orders (2 = repeat customers). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minOrders?: number;

  @IsOptional()
  @IsIn(['true', 'false'])
  marketingConsent?: 'true' | 'false';

  /** Only customers in this group (key, e.g. VIP). */
  @IsOptional()
  @Matches(/^[A-Za-z][A-Za-z0-9_]{1,23}$/)
  segment?: string;

  @IsOptional()
  @IsIn(CUSTOMER_SORTS)
  sort?: CustomerSort;

  @IsOptional()
  @IsIn(['ASC', 'DESC', 'asc', 'desc'])
  order?: string;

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

class CustomerFieldsDto {
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(30)
  altPhone?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null && v !== '')
  @IsString()
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null && v !== '')
  @IsISO8601({ strict: true })
  dateOfBirth?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(400)
  address?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsOptional()
  @IsBoolean()
  marketingConsent?: boolean;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsIn(Object.values(ContactChannel))
  preferredChannel?: ContactChannel | null;
}

export class CreateCustomerDto extends CustomerFieldsDto {
  @IsString()
  @Length(1, 120)
  name!: string;

  @IsString()
  @Length(1, 30)
  phone!: string;
}

export class UpdateCustomerDto extends CustomerFieldsDto {
  @IsOptional()
  @IsString()
  @Length(1, 120)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  phone?: string;

  /** ACTIVE or INACTIVE. Erasing has its own action. */
  @IsOptional()
  @IsIn([CustomerStatus.Active, CustomerStatus.Inactive])
  status?: CustomerStatus;
}

export class CustomerOrdersQueryDto {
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

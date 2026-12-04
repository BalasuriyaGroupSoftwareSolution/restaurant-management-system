import { IsOptional, IsString, Length, Matches, MaxLength, Validate } from 'class-validator';
import {
  COUNTRY_CODE_PATTERN,
  CURRENCY_CODE_PATTERN,
  TENANT_SLUG_PATTERN,
} from '@dineflow/validation';
import { IsTimeZone } from '../validators.js';

export class CreateTenantDto {
  @IsString()
  @Length(2, 120)
  name!: string;

  /** Optional; made from the name when left out. */
  @IsOptional()
  @Matches(TENANT_SLUG_PATTERN, { message: 'slug must be 3-40 lowercase letters, digits or dashes' })
  slug?: string;

  @Matches(COUNTRY_CODE_PATTERN, { message: 'countryCode must be ISO 3166-1 alpha-2, e.g. LK' })
  countryCode!: string;

  @Matches(CURRENCY_CODE_PATTERN, { message: 'currencyCode must be ISO 4217, e.g. LKR' })
  currencyCode!: string;

  @IsString()
  @MaxLength(64)
  @Validate(IsTimeZone)
  timeZone!: string;
}

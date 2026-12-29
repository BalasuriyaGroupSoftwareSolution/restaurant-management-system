import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, Validate } from 'class-validator';
import { OrderChannel } from '@dineflow/shared-types';
import { MAX_SERVICE_CHARGE_BP } from '@dineflow/tax-core';
import { BRANCH_CODE_PATTERN, INVOICE_SERIES_CODE_PATTERN, normalizeCode } from '@dineflow/validation';
import { IsTimeZone } from '../validators.js';

export class CreateBranchDto {
  @IsString()
  @Length(2, 120)
  name!: string;

  /** Short code printed in invoice numbers, e.g. "BR03". Cannot be changed later. */
  @Transform(({ value }) => (typeof value === 'string' ? normalizeCode(value) : value))
  @Matches(BRANCH_CODE_PATTERN, { message: 'code must be 1-6 letters or digits, e.g. BR03' })
  code!: string;

  /** QQQQ for tax invoice numbers. Leave out to use the branch code. Cannot be changed later. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? normalizeCode(value) : value))
  @Matches(INVOICE_SERIES_CODE_PATTERN, { message: 'invoiceSeriesCode must be 1-15 letters or digits' })
  invoiceSeriesCode?: string;

  @IsString()
  @Length(5, 400)
  address!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @IsOptional()
  @Validate(IsTimeZone)
  timeZone?: string | null;

  /** Service charge in basis points: 1000 = 10%, 0 = none. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_SERVICE_CHARGE_BP, { message: `The service charge can be 0% to ${MAX_SERVICE_CHARGE_BP / 100}%` })
  serviceChargeBp?: number;

  /** The kinds of order it is added to. Leave out for dine-in only. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(Object.values(OrderChannel), { each: true })
  serviceChargeChannels?: OrderChannel[];

  @IsString()
  taxProfileId!: string;
}

export class UpdateBranchDto extends PartialType(OmitType(CreateBranchDto, ['code', 'invoiceSeriesCode'] as const)) {
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

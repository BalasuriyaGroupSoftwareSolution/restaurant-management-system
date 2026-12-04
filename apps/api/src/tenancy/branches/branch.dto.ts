import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length, Matches, MaxLength, Validate } from 'class-validator';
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

  @IsString()
  taxProfileId!: string;
}

export class UpdateBranchDto extends PartialType(OmitType(CreateBranchDto, ['code', 'invoiceSeriesCode'] as const)) {
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

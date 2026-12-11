import { IsBoolean, IsObject, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { SegmentRule } from './segments.js';

export class CreateSegmentDto {
  @IsOptional()
  @IsString()
  @Length(2, 24)
  key?: string;

  @IsString()
  @Length(1, 60)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string | null;

  /** Checked in full by segmentRuleProblems(). */
  @IsObject()
  rule!: SegmentRule;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateSegmentDto {
  @IsOptional()
  @IsString()
  @Length(1, 60)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string | null;

  @IsOptional()
  @IsObject()
  rule?: SegmentRule;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

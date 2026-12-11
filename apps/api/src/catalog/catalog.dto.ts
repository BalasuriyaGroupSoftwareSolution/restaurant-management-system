import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ALL_TAX_CATEGORIES, PriceMode, type TaxCategory } from '@dineflow/tax-core';

/** Largest price accepted: 10,000,000,000.00 in a 2-decimal currency. */
export const MAX_PRICE_MINOR = 1_000_000_000_000;

class PriceField {
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE_MINOR)
  priceMinor!: number;
}

export class CreateCategoryDto {
  @IsString()
  @Length(1, 80)
  name!: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @Matches(/^#[0-9A-Fa-f]{6}$/, { message: 'color must look like #E07A5F' })
  color?: string | null;
}

export class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @Length(1, 80)
  name?: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @Matches(/^#[0-9A-Fa-f]{6}$/, { message: 'color must look like #E07A5F' })
  color?: string | null;
}

export class VariantInputDto extends PriceField {
  /** Leave out to add a new variant; give the id to keep an existing one. */
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @Length(1, 60)
  name!: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  /** This variant's value in the product's first option row, e.g. "Chicken". */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  option1?: string | null;

  /** Its value in the second option row, e.g. "Full". */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  option2?: string | null;
}

export class CreateProductDto extends PriceField {
  @IsString()
  categoryId!: string;

  @IsString()
  @Length(1, 120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string | null;

  @IsOptional()
  @Matches(/^[A-Za-z0-9._-]{1,40}$/, { message: 'sku may use letters, digits, dot, dash and underscore' })
  sku?: string | null;

  @IsOptional()
  @Matches(/^[0-9A-Za-z]{4,40}$/, { message: 'barcode must be 4-40 letters or digits' })
  barcode?: string | null;

  @IsIn(ALL_TAX_CATEGORIES)
  taxCategory!: TaxCategory;

  @IsIn(Object.values(PriceMode))
  priceMode!: PriceMode;

  @IsString()
  @MaxLength(16)
  unitCode!: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  kitchenStation?: string | null;

  /** Title of the first option row on the till, e.g. "Type". Leave out for plain sizes. */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  option1Name?: string | null;

  /** Title of the second option row, e.g. "Portion". */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  option2Name?: string | null;

  /** The full list of variants. Variants left out of an update are archived. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => VariantInputDto)
  variants?: VariantInputDto[];

  /** Modifier groups offered with this product, in order. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  modifierGroupIds?: string[];
}

export class UpdateProductDto {
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsString() @MaxLength(200) description?: string | null;
  @IsOptional() @Matches(/^[A-Za-z0-9._-]{1,40}$/) sku?: string | null;
  @IsOptional() @Matches(/^[0-9A-Za-z]{4,40}$/) barcode?: string | null;
  @IsOptional() @IsIn(ALL_TAX_CATEGORIES) taxCategory?: TaxCategory;
  @IsOptional() @IsIn(Object.values(PriceMode)) priceMode?: PriceMode;
  @IsOptional() @IsString() @MaxLength(16) unitCode?: string;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_PRICE_MINOR) priceMinor?: number;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsString() @MaxLength(40) kitchenStation?: string | null;
  @IsOptional() @IsString() @MaxLength(30) option1Name?: string | null;
  @IsOptional() @IsString() @MaxLength(30) option2Name?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => VariantInputDto)
  variants?: VariantInputDto[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  modifierGroupIds?: string[];
}

export class ModifierInputDto extends PriceField {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @Length(1, 80)
  name!: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class SaveModifierGroupDto {
  @IsString()
  @Length(1, 80)
  name!: string;

  @IsInt()
  @Min(0)
  @Max(20)
  minSelect!: number;

  @IsInt()
  @Min(1)
  @Max(20)
  maxSelect!: number;

  /** The full list of choices. Choices left out of an update are archived. */
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ModifierInputDto)
  modifiers!: ModifierInputDto[];
}

export class SetBranchProductDto {
  /** Set for a variant; leave out for the product itself. */
  @IsOptional()
  @IsString()
  variantId?: string;

  /** null = use the default price. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE_MINOR)
  priceMinor?: number | null;

  @IsBoolean()
  available!: boolean;
}

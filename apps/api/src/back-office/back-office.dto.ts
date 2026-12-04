import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, MaxLength, Min, ValidateNested } from 'class-validator';

export class CreateStockItemDto {
  @IsString() @Length(1, 120) name!: string;
  @IsString() @MaxLength(16) unitCode!: string;
  @IsOptional() @IsInt() @Min(0) unitCostMinor?: number | null;
  @IsOptional() @IsNumber() @Min(0) reorderLevel?: number;
}

export class UpdateStockItemDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsInt() @Min(0) unitCostMinor?: number | null;
  @IsOptional() @IsNumber() @Min(0) reorderLevel?: number;
  @IsOptional() @IsBoolean() archived?: boolean;
}

export class RecipeLineDto {
  @IsString() @MaxLength(12) stockItemId!: string;
  @IsOptional() @IsString() @MaxLength(12) variantId?: string | null;
  @IsNumber() quantity!: number;
}

export class SetRecipeDto {
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => RecipeLineDto) lines!: RecipeLineDto[];
}

export class StockMovementDto {
  @IsString() @MaxLength(12) stockItemId!: string;
  @IsIn(['RECEIVE', 'WASTE', 'ADJUST']) type!: 'RECEIVE' | 'WASTE' | 'ADJUST';
  @IsNumber() quantity!: number;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
  @IsOptional() @IsInt() @Min(0) unitCostMinor?: number | null;
}

export class StockCountLineDto {
  @IsString() @MaxLength(12) stockItemId!: string;
  @IsNumber() counted!: number;
}

export class StockCountDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => StockCountLineDto) lines!: StockCountLineDto[];
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

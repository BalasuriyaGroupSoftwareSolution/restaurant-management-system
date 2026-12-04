import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';

export class InvoiceRequestDto {
  @IsIn(['TAX_INVOICE', 'COMMERCIAL_INVOICE'])
  kind!: 'TAX_INVOICE' | 'COMMERCIAL_INVOICE';

  @IsOptional()
  @IsString()
  @MaxLength(20)
  buyerTin?: string | null;

  @IsString()
  @Length(1, 200)
  buyerName!: string;

  @IsString()
  @Length(1, 400)
  buyerAddress!: string;
}

export class CreditNoteDto {
  @IsString()
  @Length(3, 300)
  reason!: string;
}

export class FiledManuallyDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  documentIds!: string[];

  /** E.g. the e-Service acknowledgement number or the CSV upload reference. */
  @IsString()
  @Length(1, 100)
  reference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

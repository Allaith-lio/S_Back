import { Transform } from 'class-transformer';
import { IsDateString, IsInt, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CreateInventoryDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  scientificName: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  form: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  strength: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  manufacturer: string;

  @IsInt()
  @Min(0)
  quantity: number;

  @IsDateString()
  expiry_date: string;

  @IsInt()
  @Min(0)
  low_stock_threshold: number;
}

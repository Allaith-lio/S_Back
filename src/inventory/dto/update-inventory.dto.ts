import {
  IsDateString,
  IsInt,
  Min,
  ValidateIf,
} from 'class-validator';

export class UpdateInventoryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  quantity?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsDateString()
  expiry_date?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(0)
  low_stock_threshold?: number;
}

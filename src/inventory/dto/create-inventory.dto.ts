import { IsDateString, IsInt, IsMongoId, Min } from 'class-validator';

export class CreateInventoryDto {
  @IsMongoId()
  medicine_id: string;

  @IsInt()
  @Min(0)
  quantity: number;

  @IsDateString()
  expiry_date: string;

  @IsInt()
  @Min(0)
  low_stock_threshold: number;
}

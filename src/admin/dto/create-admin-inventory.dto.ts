import { IsMongoId } from 'class-validator';
import { CreateInventoryDto } from '../../inventory/dto/create-inventory.dto';

export class CreateAdminInventoryDto extends CreateInventoryDto {
  @IsMongoId()
  pharmacy_id: string;
}

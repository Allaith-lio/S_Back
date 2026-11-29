import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { Inventory, InventorySchema } from '../schemas/inventory.schema';
import { Medicine, MedicineSchema } from '../schemas/medication.schema';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: Inventory.name, schema: InventorySchema },
      { name: Medicine.name, schema: MedicineSchema },
    ]),
  ],
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService, MongooseModule],
})
export class InventoryModule {}

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ExchangesModule } from '../exchanges/exchanges.module';
import { Inventory, InventorySchema } from '../schemas/inventory.schema';
import { Medicine, MedicineSchema } from '../schemas/medication.schema';
import { Pharmacy, PharmacySchema } from '../schemas/pharmacy.schema';
import { InventoryAlertsService } from './inventory-alerts.service';

@Module({
  imports: [
    ExchangesModule,
    MongooseModule.forFeature([
      { name: Inventory.name, schema: InventorySchema },
      { name: Medicine.name, schema: MedicineSchema },
      { name: Pharmacy.name, schema: PharmacySchema },
    ]),
  ],
  providers: [InventoryAlertsService],
  exports: [InventoryAlertsService],
})
export class InventoryAlertsModule {}

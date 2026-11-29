import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { ExchangeRequest, ExchangeRequestSchema } from '../schemas/exchange-request.schema';
import { Inventory, InventorySchema } from '../schemas/inventory.schema';
import { Medicine, MedicineSchema } from '../schemas/medication.schema';
import { Notification, NotificationSchema } from '../schemas/notification.schema';
import { Pharmacy, PharmacySchema } from '../schemas/pharmacy.schema';
import { ExchangesController } from './exchanges.controller';
import { ExchangesService } from './exchanges.service';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: ExchangeRequest.name, schema: ExchangeRequestSchema },
      { name: Inventory.name, schema: InventorySchema },
      { name: Pharmacy.name, schema: PharmacySchema },
      { name: Medicine.name, schema: MedicineSchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [ExchangesController],
  providers: [ExchangesService],
  exports: [ExchangesService],
})
export class ExchangesModule {}

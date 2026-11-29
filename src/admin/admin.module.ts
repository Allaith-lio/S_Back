import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { ExchangeRequest, ExchangeRequestSchema } from '../schemas/exchange-request.schema';
import { Inventory, InventorySchema } from '../schemas/inventory.schema';
import { Medicine, MedicineSchema } from '../schemas/medication.schema';
import { Notification, NotificationSchema } from '../schemas/notification.schema';
import { Pharmacy, PharmacySchema } from '../schemas/pharmacy.schema';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: Pharmacy.name, schema: PharmacySchema },
      { name: Inventory.name, schema: InventorySchema },
      { name: Medicine.name, schema: MedicineSchema },
      { name: ExchangeRequest.name, schema: ExchangeRequestSchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}

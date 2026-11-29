import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { ExchangeRequest, ExchangeRequestSchema } from '../schemas/exchange-request.schema';
import { Inventory, InventorySchema } from '../schemas/inventory.schema';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: Inventory.name, schema: InventorySchema },
      { name: ExchangeRequest.name, schema: ExchangeRequestSchema },
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}

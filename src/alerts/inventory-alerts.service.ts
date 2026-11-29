import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import cron from 'node-cron';
import type { ScheduledTask } from 'node-cron';
import { Model } from 'mongoose';
import {
  readNonNegativeInteger,
  readPositiveInteger,
} from '../common/config/numeric-setting';
import { ExchangesService } from '../exchanges/exchanges.service';
import { ExchangeReason } from '../schemas/exchange-request.schema';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { Pharmacy } from '../schemas/pharmacy.schema';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class InventoryAlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InventoryAlertsService.name);
  private task: ScheduledTask | undefined;

  constructor(
    @InjectModel(Inventory.name)
    private readonly inventory: Model<Inventory>,
    @InjectModel(Medicine.name)
    private readonly medicines: Model<Medicine>,
    @InjectModel(Pharmacy.name)
    private readonly pharmacies: Model<Pharmacy>,
    private readonly exchanges: ExchangesService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    const expression = this.config.get<string>('JOB_CRON', '0 */3 * * *');
    if (!cron.validate(expression)) {
      throw new Error('JOB_CRON is not a valid cron expression');
    }

    this.task = cron.schedule(
      expression,
      () => {
        void this.scanAndNotify().catch((error: unknown) => {
          this.logger.error(
            'Scheduled inventory alert scan failed',
            error instanceof Error ? error.stack : String(error),
          );
        });
      },
      { name: 'inventory-alerts', noOverlap: true },
    );
    this.logger.log(`Inventory alert job scheduled: ${expression}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.task?.stop();
    await this.task?.destroy();
  }

  async scanAndNotify(now = new Date()): Promise<void> {
    const expiryAlertDays = readNonNegativeInteger(
      this.config,
      'EXPIRY_ALERT_DAYS',
      60,
    );
    const reminderHours = readPositiveInteger(
      this.config,
      'ALERT_REMINDER_HOURS',
      24,
    );
    const today = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const expiryLimit = new Date(
      today.getTime() + expiryAlertDays * DAY_IN_MS,
    );
    const activePharmacies = await this.pharmacies
      .find({ isActive: true })
      .select('_id')
      .exec();
    const items = await this.inventory
      .find({ pharmacyId: { $in: activePharmacies.map(({ _id }) => _id) } })
      .exec();

    for (const item of items) {
      if (item.snoozedUntil && item.snoozedUntil > now) continue;

      const reasons: ExchangeReason[] = [];
      if (item.quantity <= item.lowStockThreshold) {
        reasons.push('low_stock');
      }
      if (
        item.quantity > 0 &&
        item.expiryDate >= today &&
        item.expiryDate <= expiryLimit
      ) {
        reasons.push('expiring');
      }
      if (!reasons.length) continue;

      const medicine = await this.medicines
        .findById(item.medicineId)
        .select('name')
        .exec();
      if (!medicine) {
        throw new Error(
          `Medicine ${item.medicineId.toString()} for inventory ${item.id} was not found`,
        );
      }

      for (const reason of reasons) {
        await this.exchanges.createAutomaticAlert(
          item,
          reason,
          medicine.name,
          now,
        );
      }
    }

    await this.exchanges.remindOwners(now, reminderHours);
  }
}

import { ConfigService } from '@nestjs/config';
import { Model, Types } from 'mongoose';
import { ExchangesService } from '../exchanges/exchanges.service';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { Pharmacy } from '../schemas/pharmacy.schema';
import { InventoryAlertsService } from './inventory-alerts.service';

describe('InventoryAlertsService', () => {
  const inventoryModel = { find: jest.fn() };
  const medicineModel = { findById: jest.fn() };
  const pharmacyModel = { find: jest.fn() };
  const exchangeService = {
    createAutomaticAlert: jest.fn().mockResolvedValue(undefined),
    remindOwners: jest.fn().mockResolvedValue(undefined),
  };
  const config = {
    get: jest.fn((key: string, fallback?: string) => {
      const values: Record<string, string> = {
        EXPIRY_ALERT_DAYS: '60',
        ALERT_REMINDER_HOURS: '24',
      };
      return values[key] ?? fallback;
    }),
  };
  let service: InventoryAlertsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new InventoryAlertsService(
      inventoryModel as unknown as Model<Inventory>,
      medicineModel as unknown as Model<Medicine>,
      pharmacyModel as unknown as Model<Pharmacy>,
      exchangeService as unknown as ExchangesService,
      config as unknown as ConfigService,
    );
  });

  it('creates only due low-stock and expiring alerts, respecting snoozes', async () => {
    const now = new Date('2026-01-01T12:00:00.000Z');
    const inventoryId = new Types.ObjectId();
    const medicineId = new Types.ObjectId();
    const ownerId = new Types.ObjectId();
    const items = [
      {
        id: inventoryId.toString(),
        _id: inventoryId,
        medicineId,
        pharmacyId: ownerId,
        quantity: 2,
        lowStockThreshold: 5,
        expiryDate: new Date('2027-01-01'),
        snoozedUntil: null,
      },
      {
        id: new Types.ObjectId().toString(),
        _id: new Types.ObjectId(),
        medicineId,
        pharmacyId: ownerId,
        quantity: 8,
        lowStockThreshold: 2,
        expiryDate: new Date('2026-01-20'),
        snoozedUntil: null,
      },
      {
        id: new Types.ObjectId().toString(),
        _id: new Types.ObjectId(),
        medicineId,
        pharmacyId: ownerId,
        quantity: 0,
        lowStockThreshold: 2,
        expiryDate: new Date('2025-12-01'),
        snoozedUntil: new Date('2026-01-02'),
      },
      {
        id: new Types.ObjectId().toString(),
        _id: new Types.ObjectId(),
        medicineId,
        pharmacyId: ownerId,
        quantity: 4,
        lowStockThreshold: 3,
        expiryDate: new Date('2025-12-31'),
        snoozedUntil: null,
      },
    ];
    pharmacyModel.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([{ _id: ownerId }]),
    });
    inventoryModel.find.mockReturnValue({
      exec: jest.fn().mockResolvedValue(items),
    });
    medicineModel.findById.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({ name: 'Medicine A' }),
    });

    await service.scanAndNotify(now);

    expect(exchangeService.createAutomaticAlert).toHaveBeenCalledTimes(2);
    expect(exchangeService.createAutomaticAlert).toHaveBeenNthCalledWith(
      1,
      items[0],
      'low_stock',
      'Medicine A',
      now,
    );
    expect(exchangeService.createAutomaticAlert).toHaveBeenNthCalledWith(
      2,
      items[1],
      'expiring',
      'Medicine A',
      now,
    );
    expect(exchangeService.remindOwners).toHaveBeenCalledWith(now, 24);
  });

  it('rejects an invalid scheduled-job expression', () => {
    config.get.mockImplementation((key: string, fallback?: string) =>
      key === 'JOB_CRON' ? 'not a cron expression' : fallback,
    );

    expect(() => service.onModuleInit()).toThrow(
      'JOB_CRON is not a valid cron expression',
    );
  });
});

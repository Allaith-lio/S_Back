import { ConfigService } from '@nestjs/config';
import { Model, Types } from 'mongoose';
import type { AuthUser } from '../common/auth/auth-user.interface';
import { ExchangeRequest } from '../schemas/exchange-request.schema';
import { Inventory } from '../schemas/inventory.schema';
import { DashboardService } from './dashboard.service';

describe('DashboardService', () => {
  const inventory = {
    aggregate: jest.fn(),
    countDocuments: jest.fn(),
  };
  const exchanges = { countDocuments: jest.fn() };
  const config = { get: jest.fn().mockReturnValue('60') };
  const pharmacyId = new Types.ObjectId();
  const user: AuthUser = {
    sub: new Types.ObjectId().toString(),
    role: 'pharmacy',
    pharmacyId: pharmacyId.toString(),
  };
  let service: DashboardService;

  beforeEach(() => {
    jest.clearAllMocks();
    config.get.mockReturnValue('60');
    inventory.aggregate.mockReturnValue({
      exec: jest.fn().mockResolvedValue([{ count: 2 }]),
    });
    inventory.countDocuments.mockResolvedValue(3);
    exchanges.countDocuments.mockResolvedValue(1);
    service = new DashboardService(
      inventory as unknown as Model<Inventory>,
      exchanges as unknown as Model<ExchangeRequest>,
      config as unknown as ConfigService,
    );
  });

  it('counts only the current pharmacy’s inventory and active requests', async () => {
    await expect(service.getSummary(user)).resolves.toEqual({
      low_stock_count: 2,
      expiring_count: 3,
      pending_requests: 1,
    });

    expect(inventory.aggregate).toHaveBeenCalledWith([
      { $match: { pharmacyId } },
      { $match: { $expr: { $lte: ['$quantity', '$lowStockThreshold'] } } },
      { $count: 'count' },
    ]);
    expect(inventory.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ pharmacyId, quantity: { $gt: 0 } }),
    );
    expect(exchanges.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        status: { $in: ['awaiting_owner', 'pending', 'accepted'] },
      }),
    );
  });

  it('returns zero for an empty low-stock aggregate', async () => {
    inventory.aggregate.mockReturnValue({
      exec: jest.fn().mockResolvedValue([]),
    });

    await expect(service.getSummary(user)).resolves.toMatchObject({
      low_stock_count: 0,
    });
  });
});

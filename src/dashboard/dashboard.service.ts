import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { AuthUser } from '../common/auth/auth-user.interface';
import { readNonNegativeInteger } from '../common/config/numeric-setting';
import { parseObjectId } from '../common/validation/object-id';
import { ExchangeRequest } from '../schemas/exchange-request.schema';
import { Inventory } from '../schemas/inventory.schema';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(Inventory.name)
    private readonly inventory: Model<Inventory>,
    @InjectModel(ExchangeRequest.name)
    private readonly exchanges: Model<ExchangeRequest>,
    private readonly config: ConfigService,
  ) {}

  async getSummary(user: AuthUser) {
    const pharmacyId = getPharmacyId(user);
    const now = new Date();
    const today = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const expiryLimit = new Date(
      today.getTime() +
        readNonNegativeInteger(this.config, 'EXPIRY_ALERT_DAYS', 60) *
          DAY_IN_MS,
    );
    const [lowStock, expiringCount, pendingRequests] = await Promise.all([
      this.inventory
        .aggregate<{ count: number }>([
          { $match: { pharmacyId } },
          {
            $match: {
              $expr: { $lte: ['$quantity', '$lowStockThreshold'] },
            },
          },
          { $count: 'count' },
        ])
        .exec(),
      this.inventory.countDocuments({
        pharmacyId,
        quantity: { $gt: 0 },
        expiryDate: { $gte: today, $lte: expiryLimit },
      }),
      this.exchanges.countDocuments({
        status: { $in: ['awaiting_owner', 'pending', 'accepted'] },
        $or: [{ requesterPharmacyId: pharmacyId }, { providerPharmacyId: pharmacyId }],
      }),
    ]);

    return {
      low_stock_count: lowStock[0]?.count ?? 0,
      expiring_count: expiringCount,
      pending_requests: pendingRequests,
    };
  }
}

function getPharmacyId(user: AuthUser): Types.ObjectId {
  if (!user.pharmacyId) {
    throw new ForbiddenException('A pharmacy account is required');
  }
  return parseObjectId(user.pharmacyId);
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { readNonNegativeInteger } from '../common/config/numeric-setting';
import { parseObjectId } from '../common/validation/object-id';
import { CreateAdminInventoryDto } from './dto/create-admin-inventory.dto';
import { UpdatePharmacyDto } from './dto/update-pharmacy.dto';
import { ExchangeRequest } from '../schemas/exchange-request.schema';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { Notification } from '../schemas/notification.schema';
import { Pharmacy } from '../schemas/pharmacy.schema';
import { UpdateInventoryDto } from '../inventory/dto/update-inventory.dto';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(Pharmacy.name) private readonly pharmacies: Model<Pharmacy>,
    @InjectModel(Inventory.name) private readonly inventory: Model<Inventory>,
    @InjectModel(Medicine.name) private readonly medicines: Model<Medicine>,
    @InjectModel(ExchangeRequest.name)
    private readonly exchanges: Model<ExchangeRequest>,
    @InjectModel(Notification.name)
    private readonly notifications: Model<Notification>,
    @InjectConnection() private readonly connection: Connection,
    private readonly config: ConfigService,
  ) {}

  async listPharmacies() {
    const pharmacies = await this.pharmacies
      .find({})
      .sort({ createdAt: -1 })
      .exec();
    return pharmacies.map((pharmacy) => ({
      id: pharmacy.id,
      name: pharmacy.name,
      phone: pharmacy.phone,
      village: pharmacy.village,
      latitude: pharmacy.latitude,
      longitude: pharmacy.longitude,
      is_active: pharmacy.isActive,
      created_at: pharmacy.createdAt,
    }));
  }

  async updatePharmacy(id: string, dto: UpdatePharmacyDto) {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('At least one pharmacy field is required');
    }
    const pharmacyId = parseObjectId(id);
    const pharmacy = await this.pharmacies.findById(pharmacyId).exec();
    if (!pharmacy) {
      throw new NotFoundException('Pharmacy not found');
    }

    const latitude = dto.latitude ?? pharmacy.latitude;
    const longitude = dto.longitude ?? pharmacy.longitude;
    const update: {
      name?: string;
      phone?: string;
      village?: string;
      latitude?: number;
      longitude?: number;
      location: { type: 'Point'; coordinates: [number, number] };
    } = {
      location: {
        type: 'Point',
        coordinates: [longitude, latitude],
      },
    };
    if (dto.name !== undefined) update.name = dto.name;
    if (dto.phone !== undefined) update.phone = dto.phone;
    if (dto.village !== undefined) update.village = dto.village;
    if (dto.latitude !== undefined) update.latitude = dto.latitude;
    if (dto.longitude !== undefined) update.longitude = dto.longitude;
    const updated = await this.pharmacies
      .findOneAndUpdate({ _id: pharmacyId }, { $set: update }, { new: true })
      .exec();
    if (!updated) {
      throw new NotFoundException('Pharmacy not found');
    }
    return {
      id: updated.id,
      name: updated.name,
      phone: updated.phone,
      village: updated.village,
      latitude: updated.latitude,
      longitude: updated.longitude,
      is_active: updated.isActive,
    };
  }

  async deactivatePharmacy(id: string) {
    const pharmacyId = parseObjectId(id);
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const pharmacy = await this.pharmacies
          .findById(pharmacyId)
          .session(session)
          .exec();
        if (!pharmacy) {
          throw new NotFoundException('Pharmacy not found');
        }
        if (!pharmacy.isActive) return;

        pharmacy.isActive = false;
        await pharmacy.save({ session });
        const openRequests = await this.exchanges
          .find({
            status: { $in: ['awaiting_owner', 'pending', 'accepted'] },
            $or: [
              { requesterPharmacyId: pharmacyId },
              { providerPharmacyId: pharmacyId },
            ],
          })
          .session(session)
          .exec();
        for (const exchange of openRequests) {
          const otherPharmacyId = exchange.requesterPharmacyId.equals(
            pharmacyId,
          )
            ? exchange.providerPharmacyId
            : exchange.requesterPharmacyId;
          exchange.status = 'failed';
          exchange.openAlertKey = undefined;
          await exchange.save({ session });
          if (otherPharmacyId) {
            await this.notifications.create(
              [
                {
                  pharmacyId: otherPharmacyId,
                  message:
                    'An exchange request was closed because a pharmacy account was deactivated.',
                  type: 'exchange_status',
                  relatedExchangeId: exchange._id,
                },
              ],
              { session },
            );
          }
        }
      });
    } finally {
      await session.endSession();
    }

    return { id: pharmacyId.toString(), is_active: false };
  }

  async listInventory(pharmacyIdValue?: string) {
    const filter: Record<string, Types.ObjectId> = {};
    if (pharmacyIdValue) {
      const pharmacyId = parseObjectId(pharmacyIdValue);
      if (!(await this.pharmacies.exists({ _id: pharmacyId }))) {
        throw new NotFoundException('Pharmacy not found');
      }
      filter.pharmacyId = pharmacyId;
    }
    return this.inventory
      .find(filter)
      .populate('medicineId')
      .sort({ pharmacyId: 1, expiryDate: 1 })
      .exec();
  }

  async createInventory(dto: CreateAdminInventoryDto) {
    const pharmacyId = parseObjectId(dto.pharmacy_id);
    const medicineId = parseObjectId(dto.medicine_id);
    if (!(await this.pharmacies.exists({ _id: pharmacyId, isActive: true }))) {
      throw new NotFoundException('Active pharmacy not found');
    }
    if (!(await this.medicines.exists({ _id: medicineId }))) {
      throw new NotFoundException('Medicine not found');
    }
    try {
      return await this.inventory.create({
        pharmacyId,
        medicineId,
        quantity: dto.quantity,
        expiryDate: new Date(dto.expiry_date),
        lowStockThreshold: dto.low_stock_threshold,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(
          'This medicine batch already exists for the pharmacy',
        );
      }
      throw error;
    }
  }

  async updateInventory(id: string, dto: UpdateInventoryDto) {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('At least one inventory field is required');
    }
    const inventoryId = parseObjectId(id);
    const update: Record<string, number | Date | null> = {
      snoozedUntil: null,
    };
    if (dto.quantity !== undefined) update.quantity = dto.quantity;
    if (dto.expiry_date !== undefined) {
      update.expiryDate = new Date(dto.expiry_date);
    }
    if (dto.low_stock_threshold !== undefined) {
      update.lowStockThreshold = dto.low_stock_threshold;
    }
    const updated = await this.inventory
      .findOneAndUpdate(
        { _id: inventoryId },
        { $set: update },
        { new: true, runValidators: true },
      )
      .exec();
    if (!updated) {
      throw new NotFoundException('Inventory item not found');
    }
    return updated;
  }

  async deleteInventory(id: string): Promise<void> {
    const deleted = await this.inventory
      .findByIdAndDelete(parseObjectId(id))
      .exec();
    if (!deleted) {
      throw new NotFoundException('Inventory item not found');
    }
  }

  listExchanges() {
    return this.exchanges.find({}).sort({ createdAt: -1 }).exec();
  }

  async getStats() {
    const now = new Date();
    const today = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const expiryLimit = new Date(
      today.getTime() +
        readNonNegativeInteger(this.config, 'EXPIRY_ALERT_DAYS', 60) *
          DAY_IN_MS,
    );
    const [pharmacies, inventoryItems, lowStock, expiring, activeExchanges] =
      await Promise.all([
        this.pharmacies.countDocuments({ isActive: true }),
        this.inventory.countDocuments({}),
        this.inventory
          .aggregate<{ count: number }>([
            { $match: { $expr: { $lte: ['$quantity', '$lowStockThreshold'] } } },
            { $count: 'count' },
          ])
          .exec(),
        this.inventory.countDocuments({
          quantity: { $gt: 0 },
          expiryDate: { $gte: today, $lte: expiryLimit },
        }),
        this.exchanges.countDocuments({
          status: { $in: ['awaiting_owner', 'pending', 'accepted'] },
        }),
      ]);
    return {
      active_pharmacies: pharmacies,
      inventory_items: inventoryItems,
      low_stock_count: lowStock[0]?.count ?? 0,
      expiring_count: expiring,
      active_exchanges: activeExchanges,
    };
  }
}

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

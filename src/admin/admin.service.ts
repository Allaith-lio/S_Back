import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, HydratedDocument, Model, Types } from 'mongoose';
import { readNonNegativeInteger } from '../common/config/numeric-setting';
import { parseObjectId } from '../common/validation/object-id';
import { ExchangeRequest } from '../schemas/exchange-request.schema';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { Notification } from '../schemas/notification.schema';
import { Pharmacy } from '../schemas/pharmacy.schema';
import { UpdatePharmacyDto } from './dto/update-pharmacy.dto';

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

  async listMedicines() {
    const medicines = await this.medicines.find({}).sort({ name: 1 }).exec();
    return medicines.map(serializeMedicine);
  }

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
      .findOneAndUpdate({ _id: pharmacyId }, { $set: update }, { returnDocument: 'after' })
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
    const items = await this.inventory
      .find(filter)
      .populate<{
        medicineId: HydratedDocument<Medicine>;
        pharmacyId: HydratedDocument<Pharmacy>;
      }>(['medicineId', 'pharmacyId'])
      .sort({ pharmacyId: 1, expiryDate: 1 })
      .exec();
    return items.map(serializeAdminInventoryItem);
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

function serializeMedicine(
  medicine: Medicine & { _id: Types.ObjectId },
) {
  return {
    id: medicine._id.toString(),
    name: medicine.name,
    scientific_name: medicine.scientificName,
    form: medicine.form,
    strength: medicine.strength,
    manufacturer: medicine.manufacturer,
  };
}

function serializeAdminInventoryItem(item: {
  _id: Types.ObjectId;
  pharmacyId: HydratedDocument<Pharmacy> | Types.ObjectId;
  medicineId: HydratedDocument<Medicine> | Types.ObjectId;
  quantity: number;
  expiryDate: Date;
  lowStockThreshold: number;
  createdAt: Date;
  updatedAt: Date;
}) {
  const { pharmacyId, medicineId } = item;
  if (
    pharmacyId instanceof Types.ObjectId ||
    medicineId instanceof Types.ObjectId
  ) {
    throw new NotFoundException('Inventory reference is missing');
  }
  return {
    id: item._id.toString(),
    pharmacy_id: pharmacyId._id.toString(),
    pharmacy_name: pharmacyId.name,
    village: pharmacyId.village,
    pharmacy_active: pharmacyId.isActive,
    medicine_id: medicineId._id.toString(),
    medicine: {
      name: medicineId.name,
      scientific_name: medicineId.scientificName,
      form: medicineId.form,
      strength: medicineId.strength,
      manufacturer: medicineId.manufacturer,
    },
    quantity: item.quantity,
    expiry_date: item.expiryDate.toISOString().slice(0, 10),
    low_stock_threshold: item.lowStockThreshold,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

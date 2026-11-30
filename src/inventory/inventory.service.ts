import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser } from '../common/auth/auth-user.interface';
import { parseObjectId } from '../common/validation/object-id';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { CreateMedicineDto } from './dto/create-medicine.dto';

type PopulatedMedicine = Medicine & { _id: Types.ObjectId };

type InventoryRepresentation = {
  _id: Types.ObjectId;
  pharmacyId: Types.ObjectId;
  medicineId: PopulatedMedicine | Types.ObjectId;
  quantity: number;
  expiryDate: Date;
  lowStockThreshold: number;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class InventoryService {
  constructor(
    @InjectModel(Inventory.name)
    private readonly inventory: Model<Inventory>,
    @InjectModel(Medicine.name)
    private readonly medicines: Model<Medicine>,
  ) {}

  async catalog() {
    const medicines = await this.medicines.find({}).sort({ name: 1 }).exec();
    return medicines.map((medicine) => ({
      id: medicine.id,
      name: medicine.name,
      scientific_name: medicine.scientificName,
      form: medicine.form,
      strength: medicine.strength,
      manufacturer: medicine.manufacturer,
    }));
  }

  async createCatalogMedicine(dto: CreateMedicineDto) {
    try {
      const medicine = await this.medicines.create(dto);
      return {
        id: medicine.id,
        name: medicine.name,
        scientific_name: medicine.scientificName,
        form: medicine.form,
        strength: medicine.strength,
        manufacturer: medicine.manufacturer,
      };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('This medicine is already in the catalog');
      }
      throw error;
    }
  }

  async list(user: AuthUser) {
    const pharmacyId = getPharmacyId(user);
    const items = await this.inventory
      .find({ pharmacyId })
      .populate<{ medicineId: PopulatedMedicine }>('medicineId')
      .sort({ expiryDate: 1 })
      .exec();
    return items.map((item) => serializeInventory(item));
  }

  async create(user: AuthUser, dto: CreateInventoryDto) {
    const pharmacyId = getPharmacyId(user);

    const medicine = await this.medicines.findOne({
      name: dto.name,
      scientificName: dto.scientificName,
      form: dto.form,
      strength: dto.strength,
      manufacturer: dto.manufacturer,
    });
    let medicineId: Types.ObjectId;
    if (medicine) {
      medicineId = medicine._id;
    } else {
      const newMedicine = await this.medicines.create({
        name: dto.name,
        scientificName: dto.scientificName,
        form: dto.form,
        strength: dto.strength,
        manufacturer: dto.manufacturer,
      });
      medicineId = newMedicine._id;
    }

    try {
      const item = await this.inventory.create({
        pharmacyId,
        medicineId,
        quantity: dto.quantity,
        expiryDate: new Date(dto.expiry_date),
        lowStockThreshold: dto.low_stock_threshold,
      });
      const populated = await item.populate<{ medicineId: PopulatedMedicine }>(
        'medicineId',
      );
      return serializeInventory(populated);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(
          'This medicine batch already exists in your inventory',
        );
      }
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateInventoryDto) {
    const pharmacyId = getPharmacyId(user);
    const inventoryId = parseObjectId(id);
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('At least one inventory field is required');
    }

    await this.assertOwned(inventoryId, pharmacyId);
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

    const item = await this.inventory
      .findOneAndUpdate(
        { _id: inventoryId, pharmacyId },
        { $set: update },
        { returnDocument: 'after', runValidators: true },
      )
      .populate<{ medicineId: PopulatedMedicine }>('medicineId')
      .exec();
    if (!item) {
      throw new NotFoundException('Inventory item not found');
    }
    return serializeInventory(item);
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const pharmacyId = getPharmacyId(user);
    const inventoryId = parseObjectId(id);
    await this.assertOwned(inventoryId, pharmacyId);

    const deleted = await this.inventory.findOneAndDelete({
      _id: inventoryId,
      pharmacyId,
    });
    if (!deleted) {
      throw new NotFoundException('Inventory item not found');
    }
  }

  private async assertOwned(
    inventoryId: Types.ObjectId,
    pharmacyId: Types.ObjectId,
  ): Promise<void> {
    const item = await this.inventory
      .findById(inventoryId)
      .select('pharmacyId')
      .exec();
    if (!item) {
      throw new NotFoundException('Inventory item not found');
    }
    if (!item.pharmacyId.equals(pharmacyId)) {
      throw new ForbiddenException('You cannot access another pharmacy’s data');
    }
  }
}

function getPharmacyId(user: AuthUser): Types.ObjectId {
  if (!user.pharmacyId) {
    throw new ForbiddenException('A pharmacy account is required');
  }
  return parseObjectId(user.pharmacyId);
}

function serializeInventory(item: InventoryRepresentation) {
  const medicine = item.medicineId;
  if (medicine instanceof Types.ObjectId) {
    throw new NotFoundException('Medicine associated with inventory was not found');
  }

  return {
    id: item._id.toString(),
    pharmacy_id: item.pharmacyId.toString(),
    medicine_id: medicine._id.toString(),
    medicine: {
      name: medicine.name,
      scientific_name: medicine.scientificName,
      form: medicine.form,
      strength: medicine.strength,
      manufacturer: medicine.manufacturer,
    },
    quantity: item.quantity,
    expiry_date: item.expiryDate.toISOString().slice(0, 10),
    low_stock_threshold: item.lowStockThreshold,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

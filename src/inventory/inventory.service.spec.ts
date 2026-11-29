import { ForbiddenException } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { AuthUser } from '../common/auth/auth-user.interface';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { InventoryService } from './inventory.service';

describe('InventoryService', () => {
  const inventoryModel = {
    find: jest.fn(),
    create: jest.fn(),
    findById: jest.fn(),
    findOneAndUpdate: jest.fn(),
    findOneAndDelete: jest.fn(),
  };
  const medicineModel = { exists: jest.fn() };
  const ownerId = new Types.ObjectId();
  const user: AuthUser = {
    sub: new Types.ObjectId().toString(),
    role: 'pharmacy',
    pharmacyId: ownerId.toString(),
  };
  let service: InventoryService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new InventoryService(
      inventoryModel as unknown as Model<Inventory>,
      medicineModel as unknown as Model<Medicine>,
    );
  });

  it('lists only inventory belonging to the authenticated pharmacy', async () => {
    const query = {
      populate: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    inventoryModel.find.mockReturnValue(query);

    await expect(service.list(user)).resolves.toEqual([]);

    expect(inventoryModel.find).toHaveBeenCalledWith({ pharmacyId: ownerId });
    expect(query.populate).toHaveBeenCalledWith('medicineId');
  });

  it('rejects attempts to update another pharmacy’s item', async () => {
    const foreignId = new Types.ObjectId();
    const inventoryId = new Types.ObjectId();
    const query = {
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({ pharmacyId: foreignId }),
    };
    inventoryModel.findById.mockReturnValue(query);

    await expect(
      service.update(user, inventoryId.toString(), { quantity: 3 }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(inventoryModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects an empty update instead of returning a success-shaped response', async () => {
    await expect(
      service.update(user, new Types.ObjectId().toString(), {}),
    ).rejects.toThrow('At least one inventory field is required');
  });

  it('creates inventory under the JWT pharmacy, not request-supplied ownership', async () => {
    const medicineId = new Types.ObjectId();
    const batchId = new Types.ObjectId();
    const medicine = {
      _id: medicineId,
      id: medicineId.toString(),
      name: 'Paracetamol',
      scientificName: 'Acetaminophen',
      manufacturer: 'Example',
    };
    const populated = {
      _id: batchId,
      pharmacyId: ownerId,
      medicineId: medicine,
      quantity: 8,
      expiryDate: new Date('2027-01-01'),
      lowStockThreshold: 2,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    };
    const item = { populate: jest.fn().mockResolvedValue(populated) };
    medicineModel.exists.mockResolvedValue({ _id: medicineId });
    inventoryModel.create.mockResolvedValue(item);
    const dto: CreateInventoryDto = {
      medicine_id: medicineId.toString(),
      quantity: 8,
      expiry_date: '2027-01-01',
      low_stock_threshold: 2,
    };

    await expect(service.create(user, dto)).resolves.toMatchObject({
      id: batchId.toString(),
      pharmacy_id: ownerId.toString(),
      medicine_id: medicineId.toString(),
      quantity: 8,
    });

    expect(inventoryModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ pharmacyId: ownerId, medicineId }),
    );
    expect(inventoryModel.create.mock.calls[0][0]).not.toHaveProperty(
      'pharmacy_id',
    );
  });
});

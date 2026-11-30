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
  const medicineModel = { exists: jest.fn(), find: jest.fn(), findOne: jest.fn(), create: jest.fn() };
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

  it('lists medicine catalog fields for the authenticated pharmacy UI', async () => {
    const medicineId = new Types.ObjectId();
    const query = {
      sort: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        {
          id: medicineId.toString(),
          name: 'Paracetamol',
          scientificName: 'Acetaminophen',
          form: 'tablet',
          strength: '500 mg',
          manufacturer: 'Example',
        },
      ]),
    };
    medicineModel.find.mockReturnValue(query);

    await expect(service.catalog()).resolves.toEqual([
      {
        id: medicineId.toString(),
        name: 'Paracetamol',
        scientific_name: 'Acetaminophen',
        form: 'tablet',
        strength: '500 mg',
        manufacturer: 'Example',
      },
    ]);
    expect(medicineModel.find).toHaveBeenCalledWith({});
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
      name: 'TestMed',
      scientificName: 'Test compound',
      form: 'tablet',
      strength: '500 mg',
      manufacturer: 'Test Co',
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
    medicineModel.findOne.mockResolvedValue(medicine);
    inventoryModel.create.mockResolvedValue(item);
    const dto: CreateInventoryDto = {
      name: 'TestMed',
      scientificName: 'Test compound',
      form: 'tablet',
      strength: '500 mg',
      manufacturer: 'Test Co',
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
    expect(medicineModel.findOne).toHaveBeenCalledWith({
      name: 'TestMed',
      scientificName: 'Test compound',
      form: 'tablet',
      strength: '500 mg',
      manufacturer: 'Test Co',
    });
  });

  it('creates a new catalog medicine when it does not exist, then adds inventory', async () => {
    const medicineId = new Types.ObjectId();
    const batchId = new Types.ObjectId();
    const newMedicine = {
      _id: medicineId,
      id: medicineId.toString(),
      name: 'NewMed',
      scientificName: 'New compound',
      form: 'syrup',
      strength: '100 ml',
      manufacturer: 'New Co',
    };
    const populated = {
      _id: batchId,
      pharmacyId: ownerId,
      medicineId: newMedicine,
      quantity: 5,
      expiryDate: new Date('2027-06-01'),
      lowStockThreshold: 1,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    };
    const item = { populate: jest.fn().mockResolvedValue(populated) };
    medicineModel.findOne.mockResolvedValue(null);
    medicineModel.create.mockResolvedValue(newMedicine);
    inventoryModel.create.mockResolvedValue(item);
    const dto: CreateInventoryDto = {
      name: 'NewMed',
      scientificName: 'New compound',
      form: 'syrup',
      strength: '100 ml',
      manufacturer: 'New Co',
      quantity: 5,
      expiry_date: '2027-06-01',
      low_stock_threshold: 1,
    };

    await expect(service.create(user, dto)).resolves.toMatchObject({
      id: batchId.toString(),
      pharmacy_id: ownerId.toString(),
      medicine_id: medicineId.toString(),
      quantity: 5,
    });

    expect(medicineModel.findOne).toHaveBeenCalledWith({
      name: 'NewMed',
      scientificName: 'New compound',
      form: 'syrup',
      strength: '100 ml',
      manufacturer: 'New Co',
    });
    expect(medicineModel.create).toHaveBeenCalledWith({
      name: 'NewMed',
      scientificName: 'New compound',
      form: 'syrup',
      strength: '100 ml',
      manufacturer: 'New Co',
    });
    expect(inventoryModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ pharmacyId: ownerId, medicineId }),
    );
  });
});

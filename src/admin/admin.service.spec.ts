import { ConfigService } from '@nestjs/config';
import { Connection, Model, Types } from 'mongoose';
import { ExchangeRequest } from '../schemas/exchange-request.schema';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { Notification } from '../schemas/notification.schema';
import { Pharmacy } from '../schemas/pharmacy.schema';
import { AdminService } from './admin.service';

function query<T>(value: T) {
  return {
    session: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(value),
  };
}

describe('AdminService', () => {
  const pharmacies = { findById: jest.fn(), findOneAndUpdate: jest.fn() };
  const inventory = {};
  const medicines = { find: jest.fn(), create: jest.fn() };
  const exchanges = { find: jest.fn() };
  const notifications = { create: jest.fn().mockResolvedValue(undefined) };
  const session = {
    withTransaction: jest.fn(),
    endSession: jest.fn().mockResolvedValue(undefined),
  };
  const connection = { startSession: jest.fn().mockResolvedValue(session) };
  const config = { get: jest.fn().mockReturnValue('60') };
  let service: AdminService;

  beforeEach(() => {
    jest.clearAllMocks();
    session.withTransaction.mockImplementation(
      async (callback: () => Promise<void>) => callback(),
    );
    service = new AdminService(
      pharmacies as unknown as Model<Pharmacy>,
      inventory as unknown as Model<Inventory>,
      medicines as unknown as Model<Medicine>,
      exchanges as unknown as Model<ExchangeRequest>,
      notifications as unknown as Model<Notification>,
      connection as unknown as Connection,
      config as unknown as ConfigService,
    );
  });

  it('lists catalog medicines with frontend-safe identifiers and fields', async () => {
    const medicineId = new Types.ObjectId();
    const medicine = {
      _id: medicineId,
      name: 'Amoxicillin',
      scientificName: 'Amoxicillin trihydrate',
      form: 'capsule',
      strength: '500 mg',
      manufacturer: 'Example Pharma',
    };
    const query = {
      sort: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([medicine]),
    };
    medicines.find.mockReturnValue(query);

    await expect(service.listMedicines()).resolves.toEqual([
      {
        id: medicineId.toString(),
        name: medicine.name,
        scientific_name: medicine.scientificName,
        form: medicine.form,
        strength: medicine.strength,
        manufacturer: medicine.manufacturer,
      },
    ]);
    expect(medicines.find).toHaveBeenCalledWith({});
    expect(query.sort).toHaveBeenCalledWith({ name: 1 });
  });

  it('updates GeoJSON coordinates when an admin changes pharmacy location', async () => {
    const id = new Types.ObjectId();
    const original = {
      latitude: 31,
      longitude: 35,
    };
    const updated = {
      id: id.toString(),
      name: 'Pharmacy',
      phone: '+962790000000',
      village: 'Amman',
      latitude: 32,
      longitude: 36,
      isActive: true,
    };
    pharmacies.findById.mockReturnValue(query(original));
    pharmacies.findOneAndUpdate.mockReturnValue(query(updated));

    await expect(
      service.updatePharmacy(id.toString(), { latitude: 32, longitude: 36 }),
    ).resolves.toMatchObject({ latitude: 32, longitude: 36 });

    expect(pharmacies.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: id },
      {
        $set: {
          latitude: 32,
          longitude: 36,
          location: { type: 'Point', coordinates: [36, 32] },
        },
      },
      { returnDocument: 'after' },
    );
  });

  it('deactivates without deleting pharmacy data and fails open exchanges', async () => {
    const pharmacyId = new Types.ObjectId();
    const otherPharmacyId = new Types.ObjectId();
    const pharmacy = {
      _id: pharmacyId,
      isActive: true,
      save: jest.fn().mockResolvedValue(undefined),
    };
    const exchange = {
      _id: new Types.ObjectId(),
      requesterPharmacyId: pharmacyId,
      providerPharmacyId: otherPharmacyId,
      status: 'pending',
      openAlertKey: 'active-alert',
      save: jest.fn().mockResolvedValue(undefined),
    };
    pharmacies.findById.mockReturnValue(query(pharmacy));
    exchanges.find.mockReturnValue(query([exchange]));

    await expect(
      service.deactivatePharmacy(pharmacyId.toString()),
    ).resolves.toEqual({
      id: pharmacyId.toString(),
      is_active: false,
    });

    expect(pharmacy.isActive).toBe(false);
    expect(exchange.status).toBe('failed');
    expect(exchange.openAlertKey).toBeUndefined();
    expect(notifications.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          pharmacyId: otherPharmacyId,
          type: 'exchange_status',
        }),
      ],
      { session },
    );
    expect(connection.startSession).toHaveBeenCalledTimes(1);
  });
});

import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Connection, HydratedDocument, Model, Types } from 'mongoose';
import type { AuthUser } from '../common/auth/auth-user.interface';
import { ExchangeRequest } from '../schemas/exchange-request.schema';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { Notification } from '../schemas/notification.schema';
import { Pharmacy } from '../schemas/pharmacy.schema';
import { ExchangesService } from './exchanges.service';

function query<T>(value: T) {
  return {
    select: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(value),
  };
}

describe('ExchangesService', () => {
  const exchanges = {
    findById: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
  };
  const inventory = {
    findOne: jest.fn(),
    find: jest.fn(),
    updateOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };
  const pharmacies = { findById: jest.fn(), find: jest.fn() };
  const medicines = { findById: jest.fn() };
  const notifications = { create: jest.fn().mockResolvedValue(undefined) };
  const session = {
    withTransaction: jest.fn(),
    endSession: jest.fn().mockResolvedValue(undefined),
  };
  const connection = {
    startSession: jest.fn().mockResolvedValue(session),
    transaction: jest.fn(),
  };
  const config = { get: jest.fn().mockReturnValue('3') };
  const requesterId = new Types.ObjectId();
  const nearId = new Types.ObjectId();
  const farId = new Types.ObjectId();
  const user: AuthUser = {
    sub: new Types.ObjectId().toString(),
    role: 'pharmacy',
    pharmacyId: requesterId.toString(),
  };
  let service: ExchangesService;

  beforeEach(() => {
    jest.clearAllMocks();
    config.get.mockReturnValue('3');
    session.withTransaction.mockImplementation(
      async (callback: () => Promise<void>) => callback(),
    );
    connection.transaction.mockImplementation(
      async (callback: (transactionSession: object) => Promise<void>) =>
        callback(session),
    );
    service = new ExchangesService(
      exchanges as unknown as Model<ExchangeRequest>,
      inventory as unknown as Model<Inventory>,
      pharmacies as unknown as Model<Pharmacy>,
      medicines as unknown as Model<Medicine>,
      notifications as unknown as Model<Notification>,
      connection as unknown as Connection,
      config as unknown as ConfigService,
    );
  });

  it('refills only to the threshold and selects the nearest eligible pharmacy', async () => {
    const requester = {
      _id: requesterId,
      name: 'Requester',
      village: 'Central',
      latitude: 0,
      longitude: 0,
    };
    const nearProvider = {
      _id: nearId,
      name: 'Near pharmacy',
      village: 'North',
      latitude: 0.1,
      longitude: 0,
    };
    const farProvider = {
      _id: farId,
      name: 'Far pharmacy',
      village: 'South',
      latitude: 1,
      longitude: 0,
    };
    const exchange = {
      _id: new Types.ObjectId(),
      id: 'exchange-1',
      requesterPharmacyId: requesterId,
      requesterInventoryId: new Types.ObjectId(),
      medicineId: new Types.ObjectId(),
      quantity: 1,
      reason: 'low_stock',
      status: 'awaiting_owner',
      attemptNumber: 0,
      triedPharmacyIds: [],
      save: jest.fn().mockResolvedValue(undefined),
    };
    const ownerStock = {
      quantity: 3,
      lowStockThreshold: 10,
      expiryDate: new Date('2027-01-01'),
    };
    const nearStock = {
      _id: new Types.ObjectId(),
      quantity: 12,
      lowStockThreshold: 10,
      expiryDate: new Date('2027-01-01'),
    };
    const farStock = {
      _id: new Types.ObjectId(),
      quantity: 20,
      lowStockThreshold: 5,
      expiryDate: new Date('2027-01-01'),
    };

    pharmacies.findById.mockReturnValue(query(requester));
    exchanges.findById.mockReturnValue(query(exchange));
    inventory.findOne.mockReturnValue(query(ownerStock));
    pharmacies.find.mockReturnValue(query([farProvider, nearProvider]));
    inventory.find.mockImplementation((filter: { pharmacyId: Types.ObjectId }) =>
      Object.assign(
        {
          sort: jest.fn().mockReturnThis(),
          exec: jest
            .fn()
            .mockResolvedValue(
              filter.pharmacyId.equals(nearId) ? [nearStock] : [farStock],
            ),
        },
      ),
    );
    medicines.findById.mockReturnValue(query({ name: 'Paracetamol' }));

    await expect(service.confirm(user, '507f1f77bcf86cd799439011', 'confirm'))
      .resolves.toEqual({ id: 'exchange-1', status: 'pending' });

    expect(exchange.quantity).toBe(7);
    expect(exchange.providerPharmacyId).toBe(farId);
    expect(exchange.providerInventoryId).toBe(farStock._id);
    expect(exchange.triedPharmacyIds).toEqual([farId]);
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ pharmacyId: farId }),
    );
  });

  it('does not let a different pharmacy respond to an exchange', async () => {
    const exchange = {
      providerPharmacyId: new Types.ObjectId(),
      status: 'pending',
    };
    const currentPharmacy = {
      _id: requesterId,
      name: 'Current pharmacy',
      village: 'Central',
      latitude: 0,
      longitude: 0,
    };
    pharmacies.findById.mockReturnValue(query(currentPharmacy));
    exchanges.findById.mockReturnValue(query(exchange));

    await expect(
      service.respond(user, '507f1f77bcf86cd799439011', 'accept'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('retries a rejected request from the requester’s location', async () => {
    const provider = {
      _id: nearId,
      name: 'Previous provider',
      village: 'North',
      latitude: 0.1,
      longitude: 0,
    };
    const requester = {
      _id: requesterId,
      name: 'Requester',
      village: 'Central',
      latitude: 0,
      longitude: 0,
    };
    const nextProviderId = new Types.ObjectId();
    const nextProvider = {
      _id: nextProviderId,
      name: 'Next provider',
      village: 'West',
      latitude: 0.2,
      longitude: 0,
    };
    const exchange = {
      id: 'exchange-2',
      requesterPharmacyId: requesterId,
      providerPharmacyId: nearId,
      providerInventoryId: new Types.ObjectId(),
      medicineId: new Types.ObjectId(),
      quantity: 5,
      reason: 'low_stock',
      status: 'pending',
      attemptNumber: 1,
      triedPharmacyIds: [nearId],
      save: jest.fn().mockResolvedValue(undefined),
    };
    pharmacies.findById.mockImplementation((id: Types.ObjectId) =>
      query(id.equals(nearId) ? provider : requester),
    );
    exchanges.findById.mockReturnValue(query(exchange));
    pharmacies.find.mockReturnValue(query([nextProvider]));
    inventory.find.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        {
          _id: new Types.ObjectId(),
          quantity: 20,
          lowStockThreshold: 5,
          expiryDate: new Date('2027-01-01'),
        },
      ]),
    });
    medicines.findById.mockReturnValue(query({ name: 'Paracetamol' }));

    await expect(
      service.respond(
        {
          ...user,
          pharmacyId: nearId.toString(),
        },
        '507f1f77bcf86cd799439012',
        'reject',
      ),
    ).resolves.toEqual({ id: 'exchange-2', status: 'pending' });

    expect(pharmacies.find).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: expect.objectContaining({
          $nin: expect.arrayContaining([requesterId, nearId]),
        }),
      }),
    );
    expect(exchange.providerPharmacyId).toBe(nextProviderId);
    expect(exchange.attemptNumber).toBe(2);
  });

  it('updates both pharmacies’ inventory atomically when an exchange completes', async () => {
    const exchangeId = new Types.ObjectId();
    const requesterInventoryId = new Types.ObjectId();
    const providerInventoryId = new Types.ObjectId();
    const medicineId = new Types.ObjectId();
    const requesterId = new Types.ObjectId();
    const providerId = new Types.ObjectId();
    const exchange = {
      _id: exchangeId,
      id: exchangeId.toString(),
      requesterPharmacyId: requesterId,
      providerPharmacyId: providerId,
      requesterInventoryId,
      providerInventoryId,
      medicineId,
      quantity: 3,
      reason: 'low_stock',
      status: 'accepted',
      openAlertKey: 'active-alert',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const source = {
      expiryDate: new Date('2027-01-01'),
    };
    const receivingBatch = {
      quantity: 2,
      snoozedUntil: new Date(),
      save: jest.fn().mockResolvedValue(undefined),
    };
    exchanges.findById.mockReturnValue(query(exchange));
    exchanges.findOne.mockReturnValue(query(exchange));
    inventory.findOneAndUpdate.mockReturnValue(query(source));
    inventory.findOne.mockReturnValue(query(receivingBatch));

    await expect(
      service.complete(
        { ...user, pharmacyId: requesterId.toString() },
        exchangeId.toString(),
      ),
    ).resolves.toEqual({
      id: exchangeId.toString(),
      status: 'completed',
    });

    expect(inventory.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: providerInventoryId,
        pharmacyId: providerId,
        medicineId,
        quantity: { $gte: 3 },
      }),
      {
        $inc: { quantity: -3 },
        $set: { snoozedUntil: null },
      },
      expect.objectContaining({ session, returnDocument: 'after' }),
    );
    expect(receivingBatch.quantity).toBe(5);
    expect(receivingBatch.snoozedUntil).toBeNull();
    expect(receivingBatch.save).toHaveBeenCalledWith({ session });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ pharmacyId: requesterId }),
        expect.objectContaining({ pharmacyId: providerId }),
      ]),
      { session, ordered: true },
    );
    expect(exchange.status).toBe('completed');
    expect(exchange.openAlertKey).toBeUndefined();
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it('creates only one owner alert for each open inventory-item reason', async () => {
    const item = {
      _id: new Types.ObjectId(),
      pharmacyId: requesterId,
      medicineId: new Types.ObjectId(),
      quantity: 2,
      lowStockThreshold: 5,
    };
    const createdExchange = { _id: new Types.ObjectId() };
    exchanges.findOne.mockReturnValue(query(null));
    exchanges.create.mockResolvedValue([createdExchange]);
    inventory.updateOne.mockResolvedValue({ modifiedCount: 1 });

    await service.createAutomaticAlert(
      item as unknown as HydratedDocument<Inventory>,
      'low_stock',
      'Medicine A',
      new Date('2026-01-01'),
    );

    expect(exchanges.create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          requesterPharmacyId: requesterId,
          quantity: 3,
          reason: 'low_stock',
          status: 'awaiting_owner',
        }),
      ],
      { session },
    );
    expect(notifications.create).toHaveBeenCalledTimes(1);
    expect(inventory.updateOne).toHaveBeenCalledTimes(1);
  });

  it('reminds an ignored owner at most once after the configured interval', async () => {
    const now = new Date('2026-01-03T00:00:00.000Z');
    const exchange = {
      _id: new Types.ObjectId(),
      requesterPharmacyId: requesterId,
      medicineId: new Types.ObjectId(),
    };
    const queryResult = query([exchange]);
    exchanges.find.mockReturnValue(queryResult);
    const claimed = {
      ...exchange,
    };
    exchanges.findOneAndUpdate.mockReturnValue(query(claimed));
    medicines.findById.mockReturnValue(query({ name: 'Medicine A' }));

    await service.remindOwners(now, 24);

    expect(exchanges.find).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'awaiting_owner',
        autoGenerated: true,
      }),
    );
    expect(exchanges.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: exchange._id,
        status: 'awaiting_owner',
        $or: expect.arrayContaining([
          expect.objectContaining({
            lastReminderAt: { $lte: new Date('2026-01-02T00:00:00.000Z') },
          }),
        ]),
      }),
      { $set: { lastReminderAt: now } },
      { returnDocument: 'after' },
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        pharmacyId: requesterId,
        message: expect.stringContaining('Medicine A'),
      }),
    );
  });
});

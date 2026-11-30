import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import {
  Connection,
  HydratedDocument,
  Model,
  Types,
} from 'mongoose';
import type { AuthUser } from '../common/auth/auth-user.interface';
import {
  readNonNegativeInteger,
  readPositiveInteger,
} from '../common/config/numeric-setting';
import { parseObjectId } from '../common/validation/object-id';
import { ExchangeReason, ExchangeRequest } from '../schemas/exchange-request.schema';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { NOTIFICATION_TYPES, Notification } from '../schemas/notification.schema';
import { Pharmacy } from '../schemas/pharmacy.schema';

type Candidate = {
  pharmacy: HydratedDocument<Pharmacy>;
  inventory: HydratedDocument<Inventory> | null;
  distanceKm: number;
};

const DAY_IN_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ExchangesService {
  constructor(
    @InjectModel(ExchangeRequest.name)
    private readonly exchanges: Model<ExchangeRequest>,
    @InjectModel(Inventory.name)
    private readonly inventory: Model<Inventory>,
    @InjectModel(Pharmacy.name)
    private readonly pharmacies: Model<Pharmacy>,
    @InjectModel(Medicine.name)
    private readonly medicines: Model<Medicine>,
    @InjectModel(Notification.name)
    private readonly notifications: Model<Notification>,
    @InjectConnection() private readonly connection: Connection,
    private readonly config: ConfigService,
  ) {}

  async incoming(user: AuthUser) {
    const pharmacy = await this.getPharmacy(user);
    const requests = await this.exchanges
      .find({
        providerPharmacyId: pharmacy._id,
        status: { $in: ['pending', 'accepted'] },
      })
      .sort({ createdAt: -1 })
      .exec();
    return Promise.all(
      requests.map((exchange) =>
        this.serializeIncoming(exchange, pharmacy),
      ),
    );
  }

  async outgoing(user: AuthUser) {
    const pharmacy = await this.getPharmacy(user);
    const requests = await this.exchanges
      .find({ requesterPharmacyId: pharmacy._id })
      .sort({ createdAt: -1 })
      .exec();
    return Promise.all(
      requests.map((exchange) =>
        this.serializeOutgoing(exchange, pharmacy),
      ),
    );
  }

  async confirm(
    user: AuthUser,
    exchangeIdValue: string,
    action: 'confirm' | 'dismiss',
  ) {
    const pharmacy = await this.getPharmacy(user);
    const exchange = await this.getExchange(exchangeIdValue);
    this.assertPharmacy(exchange.requesterPharmacyId, pharmacy._id);
    if (exchange.status !== 'awaiting_owner') {
      throw new ConflictException('This request is no longer awaiting confirmation');
    }

    if (action === 'dismiss') {
      return this.dismiss(exchange, pharmacy);
    }

    const requesterInventory = await this.inventory
      .findOne({
        _id: exchange.requesterInventoryId,
        pharmacyId: pharmacy._id,
      })
      .exec();
    if (!requesterInventory) {
      return this.failRequest(
        exchange,
        pharmacy,
        'The inventory item is no longer available',
      );
    }

    const quantity =
      exchange.reason === 'low_stock'
        ? requesterInventory.lowStockThreshold - requesterInventory.quantity
        : requesterInventory.quantity;
    if (quantity < 1) {
      return this.failRequest(
        exchange,
        pharmacy,
        'The inventory no longer needs this exchange',
      );
    }
    if (
      exchange.reason === 'expiring' &&
      requesterInventory.expiryDate < this.minimumExpiryDate()
    ) {
      return this.failRequest(
        exchange,
        pharmacy,
        'This medicine does not have enough shelf life to exchange',
      );
    }

    exchange.quantity = quantity;
    const candidate = await this.findCandidate(exchange, pharmacy, quantity);
    if (!candidate) {
      return this.failRequest(
        exchange,
        pharmacy,
        'No suitable pharmacy was found for this request',
      );
    }

    exchange.providerPharmacyId = candidate.pharmacy._id;
    exchange.providerInventoryId = candidate.inventory?._id ?? null;
    exchange.status = 'pending';
    exchange.attemptNumber = 1;
    exchange.triedPharmacyIds = [candidate.pharmacy._id];
    await exchange.save();
    await this.notifyProvider(exchange, pharmacy, candidate);
    return { id: exchange.id, status: exchange.status };
  }

  private async dismiss(
    exchange: HydratedDocument<ExchangeRequest>,
    pharmacy: HydratedDocument<Pharmacy>,
  ) {
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const current = await this.exchanges
          .findOne({
            _id: exchange._id,
            requesterPharmacyId: pharmacy._id,
            status: 'awaiting_owner',
          })
          .session(session)
          .exec();
        if (!current) {
          throw new ConflictException(
            'This request is no longer awaiting confirmation',
          );
        }
        current.status = 'dismissed';
        current.openAlertKey = undefined;
        await current.save({ session });
        await this.inventory.updateOne(
          { _id: current.requesterInventoryId, pharmacyId: pharmacy._id },
          {
            $set: {
              snoozedUntil: new Date(Date.now() + DAY_IN_MS),
            },
          },
          { session },
        );
        exchange.status = current.status;
      });
    } finally {
      await session.endSession();
    }
    return { id: exchange.id, status: exchange.status };
  }

  async respond(
    user: AuthUser,
    exchangeIdValue: string,
    action: 'accept' | 'reject',
  ) {
    const pharmacy = await this.getPharmacy(user);
    const exchange = await this.getExchange(exchangeIdValue);
    if (!exchange.providerPharmacyId) {
      throw new ConflictException('This request has no provider');
    }
    this.assertPharmacy(exchange.providerPharmacyId, pharmacy._id);
    if (exchange.status !== 'pending') {
      throw new ConflictException('This request is not awaiting a response');
    }

    if (action === 'reject') {
      return this.retryWithNextProvider(exchange);
    }

    if (!(await this.providerCanFulfill(exchange, pharmacy._id))) {
      return this.retryWithNextProvider(exchange);
    }

    exchange.status = 'accepted';
    await exchange.save();
    const [requester, provider] = await Promise.all([
      this.pharmacies.findById(exchange.requesterPharmacyId).exec(),
      this.pharmacies.findById(exchange.providerPharmacyId).exec(),
    ]);
    if (!requester || !provider) {
      throw new NotFoundException('A pharmacy associated with this request was not found');
    }
    await Promise.all([
      this.createNotification(
        requester._id,
        `Your exchange request was accepted by ${provider.name}.`,
        'exchange_status',
        exchange._id,
      ),
      this.createNotification(
        provider._id,
        'You accepted an exchange request. Contact details are now available.',
        'exchange_status',
        exchange._id,
      ),
    ]);

    return {
      id: exchange.id,
      status: exchange.status,
      requester_phone: requester.phone,
      provider_phone: provider.phone,
    };
  }

  async complete(user: AuthUser, exchangeIdValue: string) {
    const userPharmacyId = getPharmacyId(user);
    const exchangeId = parseObjectId(exchangeIdValue);
    const currentExchange = await this.exchanges.findById(exchangeId).exec();
    if (!currentExchange) {
      throw new NotFoundException('Exchange request not found');
    }
    if (
      !currentExchange.requesterPharmacyId.equals(userPharmacyId) &&
      !currentExchange.providerPharmacyId?.equals(userPharmacyId)
    ) {
      throw new ForbiddenException('You are not part of this exchange');
    }
    if (currentExchange.status !== 'accepted') {
      throw new ConflictException('Only accepted exchanges can be completed');
    }

    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const exchange = await this.exchanges
          .findOne({ _id: exchangeId, status: 'accepted' })
          .session(session)
          .exec();
        if (!exchange || !exchange.providerPharmacyId) {
          throw new ConflictException('This exchange is no longer accepted');
        }

        const requesterId = exchange.requesterPharmacyId;
        const providerId = exchange.providerPharmacyId;
        const requesterIsGiver = exchange.reason === 'expiring';
        const giverId = requesterIsGiver ? requesterId : providerId;
        const receiverId = requesterIsGiver ? providerId : requesterId;
        const sourceInventoryId = requesterIsGiver
          ? exchange.requesterInventoryId
          : exchange.providerInventoryId;
        if (!sourceInventoryId) {
          throw new ConflictException('The giving inventory batch is unavailable');
        }

        const source = await this.inventory
          .findOneAndUpdate(
            {
              _id: sourceInventoryId,
              pharmacyId: giverId,
              medicineId: exchange.medicineId,
              quantity: { $gte: exchange.quantity },
              expiryDate: { $gte: this.minimumExpiryDate() },
            },
            { $inc: { quantity: -exchange.quantity }, $set: { snoozedUntil: null } },
            { returnDocument: 'after', session },
          )
          .exec();
        if (!source) {
          throw new ConflictException(
            'The giving pharmacy no longer has enough eligible stock',
          );
        }

        const receivingBatch = await this.inventory
          .findOne({
            pharmacyId: receiverId,
            medicineId: exchange.medicineId,
            expiryDate: source.expiryDate,
          })
          .session(session)
          .exec();
        if (receivingBatch) {
          receivingBatch.quantity += exchange.quantity;
          receivingBatch.snoozedUntil = null;
          await receivingBatch.save({ session });
        } else {
          const existingBatch = await this.inventory
            .findOne({
              pharmacyId: receiverId,
              medicineId: exchange.medicineId,
            })
            .session(session)
            .exec();
          await this.inventory.create(
            [
              {
                pharmacyId: receiverId,
                medicineId: exchange.medicineId,
                quantity: exchange.quantity,
                expiryDate: source.expiryDate,
                lowStockThreshold: existingBatch?.lowStockThreshold ?? 0,
              },
            ],
            { session },
          );
        }

        exchange.status = 'completed';
        exchange.openAlertKey = undefined;
        await exchange.save({ session });
        await this.notifications.create(
          [
            {
              pharmacyId: requesterId,
              message: 'The medicine exchange has been completed.',
              type: 'exchange_status',
              relatedExchangeId: exchange._id,
            },
            {
              pharmacyId: providerId,
              message: 'The medicine exchange has been completed.',
              type: 'exchange_status',
              relatedExchangeId: exchange._id,
            },
          ],
          { session, ordered: true },
        );
      });
    } finally {
      await session.endSession();
    }

    return { id: exchangeId.toString(), status: 'completed' };
  }

  async createAutomaticAlert(
    item: HydratedDocument<Inventory>,
    reason: ExchangeReason,
    medicineName: string,
    now = new Date(),
  ): Promise<void> {
    const key = `${item.pharmacyId.toString()}:${item._id.toString()}:${reason}`;
    const quantity =
      reason === 'low_stock'
        ? item.lowStockThreshold - item.quantity
        : item.quantity;
    if (quantity < 1) return;

    try {
      await this.connection.transaction(async (session) => {
        const existing = await this.exchanges
          .findOne({ openAlertKey: key })
          .session(session)
          .exec();
        if (existing) return;

        const [exchange] = await this.exchanges.create(
          [
            {
              requesterPharmacyId: item.pharmacyId,
              requesterInventoryId: item._id,
              medicineId: item.medicineId,
              quantity,
              reason,
              status: 'awaiting_owner',
              attemptNumber: 0,
              triedPharmacyIds: [],
              autoGenerated: true,
              openAlertKey: key,
              lastReminderAt: now,
            },
          ],
          { session },
        );
        await this.notifications.create(
          [
            {
              pharmacyId: item.pharmacyId,
              message: `${medicineName} ${
                reason === 'low_stock' ? 'is running low' : 'is about to expire'
              }. Do you want to exchange it?`,
              type: reason,
              relatedExchangeId: exchange._id,
            },
          ],
          { session },
        );
        await this.inventory.updateOne(
          { _id: item._id, pharmacyId: item.pharmacyId },
          { $set: { lastAlertAt: now } },
          { session },
        );
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }

  async remindOwners(now: Date, reminderHours: number): Promise<void> {
    const cutoff = new Date(now.getTime() - reminderHours * 60 * 60 * 1000);
    const requests = await this.exchanges
      .find({
        status: 'awaiting_owner',
        autoGenerated: true,
        $or: [{ lastReminderAt: null }, { lastReminderAt: { $lte: cutoff } }],
      })
      .select('_id requesterPharmacyId medicineId lastReminderAt')
      .exec();

    for (const request of requests) {
      const claimed = await this.exchanges
        .findOneAndUpdate(
          {
            _id: request._id,
            status: 'awaiting_owner',
            $or: [
              { lastReminderAt: null },
              { lastReminderAt: { $lte: cutoff } },
            ],
          },
          { $set: { lastReminderAt: now } },
          { returnDocument: 'after' },
        )
        .exec();
      if (!claimed) continue;

      const medicine = await this.medicines
        .findById(claimed.medicineId)
        .select('name')
        .exec();
      if (!medicine) {
        throw new NotFoundException('Medicine associated with an alert was not found');
      }
      await this.createNotification(
        claimed.requesterPharmacyId,
        `Reminder: ${medicine.name} still needs your exchange decision.`,
        'system',
        claimed._id,
      );
    }
  }

  private async getPharmacy(user: AuthUser) {
    const pharmacyId = getPharmacyId(user);
    const pharmacy = await this.pharmacies.findById(pharmacyId).exec();
    if (!pharmacy) {
      throw new NotFoundException('Pharmacy account was not found');
    }
    return pharmacy;
  }

  private async getExchange(value: string) {
    const exchange = await this.exchanges
      .findById(parseObjectId(value))
      .exec();
    if (!exchange) {
      throw new NotFoundException('Exchange request not found');
    }
    return exchange;
  }

  private assertPharmacy(expected: Types.ObjectId, actual: Types.ObjectId) {
    if (!expected.equals(actual)) {
      throw new ForbiddenException('You cannot access another pharmacy’s request');
    }
  }

  private async findCandidate(
    exchange: HydratedDocument<ExchangeRequest>,
    requester: HydratedDocument<Pharmacy>,
    quantity: number,
  ): Promise<Candidate | null> {
    const excludedIds = [
      requester._id,
      ...exchange.triedPharmacyIds,
    ];
    const pharmacies = await this.pharmacies
      .find({ isActive: true, _id: { $nin: excludedIds } })
      .exec();
    const ordered = pharmacies
      .map((pharmacy) => ({
        pharmacy,
        distanceKm: haversineDistanceKm(requester, pharmacy),
      }))
      .sort((left, right) => left.distanceKm - right.distanceKm);

    for (const candidate of ordered) {
      const stocks = await this.inventory
        .find({
          pharmacyId: candidate.pharmacy._id,
          medicineId: exchange.medicineId,
        })
        .sort({ expiryDate: 1 })
        .exec();
      if (exchange.reason === 'low_stock') {
        const inventory = stocks.find(
          (stock) =>
            stock.quantity - stock.lowStockThreshold >= quantity &&
            stock.expiryDate >= this.minimumExpiryDate(),
        );
        if (inventory) return { ...candidate, inventory };
      } else if (
        stocks.length === 0 ||
        stocks.some((stock) => stock.quantity <= stock.lowStockThreshold)
      ) {
        return { ...candidate, inventory: null };
      }
    }
    return null;
  }

  private async providerCanFulfill(
    exchange: HydratedDocument<ExchangeRequest>,
    providerId: Types.ObjectId,
  ): Promise<boolean> {
    if (exchange.reason === 'low_stock') {
      if (!exchange.providerInventoryId) return false;
      const stock = await this.inventory
        .findOne({
          _id: exchange.providerInventoryId,
          pharmacyId: providerId,
          medicineId: exchange.medicineId,
          quantity: { $gte: exchange.quantity },
          expiryDate: { $gte: this.minimumExpiryDate() },
        })
        .exec();
      return Boolean(
        stock &&
          stock.quantity - stock.lowStockThreshold >= exchange.quantity,
      );
    }
    const stocks = await this.inventory
      .find({ pharmacyId: providerId, medicineId: exchange.medicineId })
      .exec();
    return (
      stocks.length === 0 ||
      stocks.some((stock) => stock.quantity <= stock.lowStockThreshold)
    );
  }

  private async retryWithNextProvider(
    exchange: HydratedDocument<ExchangeRequest>,
  ) {
    const requester = await this.pharmacies
      .findById(exchange.requesterPharmacyId)
      .exec();
    if (!requester) {
      throw new NotFoundException('Requester pharmacy was not found');
    }

    const maxAttempts = readPositiveInteger(
      this.config,
      'MAX_EXCHANGE_ATTEMPTS',
      3,
    );
    if (exchange.attemptNumber >= maxAttempts) {
      return this.failRequest(
        exchange,
        requester,
        'No suitable pharmacy was found after the maximum attempts',
      );
    }

    const candidate = await this.findCandidate(
      exchange,
      requester,
      exchange.quantity,
    );
    if (!candidate) {
      return this.failRequest(
        exchange,
        requester,
        'No more suitable pharmacies were found',
      );
    }

    exchange.providerPharmacyId = candidate.pharmacy._id;
    exchange.providerInventoryId = candidate.inventory?._id ?? null;
    exchange.status = 'pending';
    exchange.attemptNumber += 1;
    exchange.triedPharmacyIds.push(candidate.pharmacy._id);
    await exchange.save();
    await this.notifyProvider(exchange, requester, candidate);
    return { id: exchange.id, status: exchange.status };
  }

  private async failRequest(
    exchange: HydratedDocument<ExchangeRequest>,
    requester: HydratedDocument<Pharmacy>,
    message: string,
  ) {
    exchange.status = 'failed';
    exchange.openAlertKey = undefined;
    await exchange.save();
    await this.createNotification(
      requester._id,
      message,
      'exchange_status',
      exchange._id,
    );
    return { id: exchange.id, status: exchange.status };
  }

  private async notifyProvider(
    exchange: HydratedDocument<ExchangeRequest>,
    requester: HydratedDocument<Pharmacy>,
    candidate: Candidate,
  ) {
    const medicine = await this.medicines
      .findById(exchange.medicineId)
      .select('name')
      .exec();
    if (!medicine) {
      throw new NotFoundException('Medicine associated with this request was not found');
    }
    const distance = candidate.distanceKm.toFixed(1);
    await this.createNotification(
      candidate.pharmacy._id,
      `Request: ${medicine.name}, quantity ${exchange.quantity}, from ${requester.name} in ${requester.village} (${distance} km away).`,
      'exchange_request',
      exchange._id,
    );
  }

  private async serializeIncoming(
    exchange: HydratedDocument<ExchangeRequest>,
    provider: HydratedDocument<Pharmacy>,
  ) {
    const [requester, medicine] = await Promise.all([
      this.pharmacies
        .findById(exchange.requesterPharmacyId)
        .select('name village phone latitude longitude')
        .exec(),
      this.medicines.findById(exchange.medicineId).select('name').exec(),
    ]);
    if (!requester || !medicine) {
      throw new NotFoundException('Exchange request data was not found');
    }
    return {
      id: exchange.id,
      medicine: medicine.name,
      quantity: exchange.quantity,
      requester_pharmacy: requester.name,
      village: requester.village,
      distance_km: Number(haversineDistanceKm(provider, requester).toFixed(1)),
      reason: exchange.reason,
      status: exchange.status,
      created_at: exchange.createdAt,
      ...(exchange.status === 'accepted'
        ? {
            requester_phone: requester.phone,
            provider_phone: provider.phone,
          }
        : {}),
    };
  }

  private async serializeOutgoing(
    exchange: HydratedDocument<ExchangeRequest>,
    requester: HydratedDocument<Pharmacy>,
  ) {
    const medicine = await this.medicines
      .findById(exchange.medicineId)
      .select('name')
      .exec();
    if (!medicine) {
      throw new NotFoundException('Medicine associated with this request was not found');
    }
    const provider = exchange.providerPharmacyId
      ? await this.pharmacies
          .findById(exchange.providerPharmacyId)
          .select('name village phone latitude longitude')
          .exec()
      : null;
    return {
      id: exchange.id,
      medicine: medicine.name,
      quantity: exchange.quantity,
      reason: exchange.reason,
      status: exchange.status,
      provider_pharmacy: provider?.name ?? null,
      provider_village: provider?.village ?? null,
      distance_km: provider
        ? Number(haversineDistanceKm(requester, provider).toFixed(1))
        : null,
      created_at: exchange.createdAt,
      ...(exchange.status === 'accepted' && provider
        ? {
            requester_phone: requester.phone,
            provider_phone: provider.phone,
          }
        : {}),
    };
  }

  private async createNotification(
    pharmacyId: Types.ObjectId,
    message: string,
    type: (typeof NOTIFICATION_TYPES)[number],
    exchangeId: Types.ObjectId,
  ) {
    await this.notifications.create({
      pharmacyId,
      message,
      type,
      relatedExchangeId: exchangeId,
    });
  }

  private minimumExpiryDate(now = new Date()): Date {
    const days = readNonNegativeInteger(this.config, 'MIN_SHELF_LIFE_DAYS', 3);
    return new Date(now.getTime() + days * DAY_IN_MS);
  }
}

function getPharmacyId(user: AuthUser): Types.ObjectId {
  if (!user.pharmacyId) {
    throw new ForbiddenException('A pharmacy account is required');
  }
  return parseObjectId(user.pharmacyId);
}

function haversineDistanceKm(
  first: Pick<Pharmacy, 'latitude' | 'longitude'>,
  second: Pick<Pharmacy, 'latitude' | 'longitude'>,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.latitude)) *
      Math.cos(radians(second.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { AuthUser } from '../common/auth/auth-user.interface';
import { parseObjectId } from '../common/validation/object-id';
import { Notification } from '../schemas/notification.schema';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private readonly notifications: Model<Notification>,
  ) {}

  async list(user: AuthUser) {
    const pharmacyId = getPharmacyId(user);
    const notifications = await this.notifications
      .find({ pharmacyId })
      .sort({ createdAt: -1 })
      .exec();
    return notifications.map((notification) => ({
      id: notification.id,
      message: notification.message,
      type: notification.type,
      related_exchange_id:
        notification.relatedExchangeId?.toString() ?? null,
      is_read: notification.isRead,
      created_at: notification.createdAt,
    }));
  }

  async markRead(user: AuthUser, id: string) {
    const pharmacyId = getPharmacyId(user);
    const notificationId = parseObjectId(id);
    const notification = await this.notifications
      .findById(notificationId)
      .select('pharmacyId')
      .exec();
    if (!notification) {
      throw new NotFoundException('Notification not found');
    }
    if (!notification.pharmacyId.equals(pharmacyId)) {
      throw new ForbiddenException('You cannot access another pharmacy’s data');
    }

    const updated = await this.notifications
      .findOneAndUpdate(
        { _id: notificationId, pharmacyId },
        { $set: { isRead: true } },
        { returnDocument: 'after' },
      )
      .exec();
    if (!updated) {
      throw new NotFoundException('Notification not found');
    }
    return {
      id: updated.id,
      is_read: updated.isRead,
    };
  }
}

function getPharmacyId(user: AuthUser): Types.ObjectId {
  if (!user.pharmacyId) {
    throw new ForbiddenException('A pharmacy account is required');
  }
  return parseObjectId(user.pharmacyId);
}

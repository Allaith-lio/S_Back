import { ForbiddenException } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import type { AuthUser } from '../common/auth/auth-user.interface';
import { Notification } from '../schemas/notification.schema';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const notifications = {
    find: jest.fn(),
    findById: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };
  const pharmacyId = new Types.ObjectId();
  const user: AuthUser = {
    sub: new Types.ObjectId().toString(),
    role: 'pharmacy',
    pharmacyId: pharmacyId.toString(),
  };
  let service: NotificationsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new NotificationsService(
      notifications as unknown as Model<Notification>,
    );
  });

  it('lists only the authenticated pharmacy’s notifications', async () => {
    const createdAt = new Date('2026-01-01');
    const query = {
      sort: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        {
          id: 'notice-1',
          message: 'Stock is low',
          type: 'low_stock',
          relatedExchangeId: null,
          isRead: false,
          createdAt,
        },
      ]),
    };
    notifications.find.mockReturnValue(query);

    await expect(service.list(user)).resolves.toEqual([
      {
        id: 'notice-1',
        message: 'Stock is low',
        type: 'low_stock',
        related_exchange_id: null,
        is_read: false,
        created_at: createdAt,
      },
    ]);
    expect(notifications.find).toHaveBeenCalledWith({ pharmacyId });
  });

  it('forbids marking another pharmacy’s notification as read', async () => {
    const notificationId = new Types.ObjectId();
    const query = {
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue({
        pharmacyId: new Types.ObjectId(),
      }),
    };
    notifications.findById.mockReturnValue(query);

    await expect(
      service.markRead(user, notificationId.toString()),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(notifications.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

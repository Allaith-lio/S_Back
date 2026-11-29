import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type NotificationDocument = HydratedDocument<Notification>;

export const NOTIFICATION_TYPES = [
  'low_stock',
  'expiring',
  'exchange_request',
  'exchange_status',
  'system',
] as const;

@Schema({ collection: 'notifications', timestamps: { createdAt: true, updatedAt: false } })
export class Notification {
  createdAt: Date;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'Pharmacy',
    required: true,
    index: true,
  })
  pharmacyId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  message: string;

  @Prop({ type: String, required: true, enum: NOTIFICATION_TYPES })
  type: (typeof NOTIFICATION_TYPES)[number];

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'ExchangeRequest',
    default: null,
  })
  relatedExchangeId: Types.ObjectId | null;

  @Prop({ required: true, default: false })
  isRead: boolean;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);
NotificationSchema.index({ pharmacyId: 1, createdAt: -1 });

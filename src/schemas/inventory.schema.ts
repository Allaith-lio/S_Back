import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type InventoryDocument = HydratedDocument<Inventory>;

@Schema({ collection: 'inventory', timestamps: true })
export class Inventory {
  createdAt: Date;

  updatedAt: Date;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'Pharmacy',
    required: true,
    index: true,
  })
  pharmacyId: Types.ObjectId;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'Medicine',
    required: true,
    index: true,
  })
  medicineId: Types.ObjectId;

  @Prop({ required: true, min: 0, validate: Number.isInteger })
  quantity: number;

  @Prop({ required: true })
  expiryDate: Date;

  @Prop({ required: true, min: 0, validate: Number.isInteger })
  lowStockThreshold: number;

  @Prop({ type: Date, default: null })
  snoozedUntil: Date | null;

  @Prop({ type: Date, default: null })
  lastAlertAt: Date | null;
}

export const InventorySchema = SchemaFactory.createForClass(Inventory);
InventorySchema.index(
  { pharmacyId: 1, medicineId: 1, expiryDate: 1 },
  { unique: true },
);

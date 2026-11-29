import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type MedicineDocument = HydratedDocument<Medicine>;

@Schema({ collection: 'medicines', timestamps: true })
export class Medicine {
  @Prop({ required: true, trim: true, index: true })
  name: string;

  @Prop({ required: true, trim: true })
  scientificName: string;

  @Prop({ required: true, trim: true })
  form: string;

  @Prop({ required: true, trim: true })
  strength: string;

  @Prop({ required: true, trim: true })
  manufacturer: string;
}

export const MedicineSchema = SchemaFactory.createForClass(Medicine);
MedicineSchema.index(
  { name: 1, scientificName: 1, form: 1, strength: 1, manufacturer: 1 },
  { unique: true },
);

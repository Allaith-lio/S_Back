import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type MedicationDocument = HydratedDocument<Medication>;

@Schema()
export class Medication {
  @Prop({ required: true, trim: true })
  medicationName: string;

  @Prop({ required: true, trim: true })
  scientificName: string;

  @Prop({ required: true })
  expirationDate: Date;

  @Prop({ required: true, min: 0, integer: true })
  quantity: number;

  @Prop({ required: true, trim: true })
  manufacturer: string;
}

export const MedicationSchema = SchemaFactory.createForClass(Medication);

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AppModule } from '../app.module';
import { Medicine } from '../schemas/medication.schema';
import { parseMedicineSeedData } from './medicine-seed-data';

const logger = new Logger('MedicineSeed');

async function seedMedicines(): Promise<void> {
  const raw = process.env.MEDICINES_JSON;
  if (!raw) {
    throw new Error('MEDICINES_JSON must be configured');
  }
  const entries = parseMedicineSeedData(raw);
  const app = await NestFactory.createApplicationContext(AppModule);
  try {
    const medicines = app.get<Model<Medicine>>(getModelToken(Medicine.name));

    for (const entry of entries) {
      const existing = await medicines.findOne(entry).exec();
      if (existing) {
        logger.log(`Already seeded: ${existing.name} (${existing.id})`);
        continue;
      }
      const medicine = await medicines.create(entry);
      logger.log(`Seeded: ${medicine.name} (${medicine.id})`);
    }
  } finally {
    await app.close();
  }
}

void seedMedicines().catch((error: unknown) => {
  logger.error(
    `Medicine seed failed (${error instanceof Error ? error.name : 'unknown error'}). Verify database access and MEDICINES_JSON configuration.`,
  );
  process.exitCode = 1;
});

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../app.module';
import { Inventory } from '../schemas/inventory.schema';
import { Medicine } from '../schemas/medication.schema';
import { Pharmacy } from '../schemas/pharmacy.schema';
import { User } from '../schemas/user.schema';

const logger = new Logger('DemoDataSeed');

async function seedDemoData(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule);
  try {
    const pharmacies = app.get<Model<Pharmacy>>(getModelToken(Pharmacy.name));
    const medicines = app.get<Model<Medicine>>(getModelToken(Medicine.name));
    const inventory = app.get<Model<Inventory>>(getModelToken(Inventory.name));
    const users = app.get<Model<User>>(getModelToken(User.name));

    // Check if demo data already exists
    const existingPharmacy = await pharmacies.findOne({ name: 'Demo Pharmacy A' }).exec();
    if (existingPharmacy) {
      logger.log('Demo data already exists; no changes made.');
      return;
    }

    // Create medicines
    const paracetamol = await medicines.create({
      name: 'Paracetamol 500mg',
      scientificName: 'Acetaminophen',
      form: 'Tablet',
      strength: '500mg',
      manufacturer: 'Generic Pharma',
    });
    logger.log(`Created medicine: ${paracetamol.name}`);

    const amoxicillin = await medicines.create({
      name: 'Amoxicillin 500mg',
      scientificName: 'Amoxicillin trihydrate',
      form: 'Capsule',
      strength: '500mg',
      manufacturer: 'Generic Pharma',
    });
    logger.log(`Created medicine: ${amoxicillin.name}`);

    // Create Pharmacy A (has low stock and expiring medicine)
    const pharmacyA = await pharmacies.create({
      name: 'Demo Pharmacy A',
      phone: '+966500000001',
      village: 'Village A',
      latitude: 24.7136,
      longitude: 46.6753,
      isActive: true,
      location: { type: 'Point', coordinates: [46.6753, 24.7136] },
    });
    logger.log(`Created pharmacy: ${pharmacyA.name}`);

    // Create User for Pharmacy A
    const userA = await users.create({
      name: 'Demo Pharmacy A Owner',
      email: 'pharmacya@demo.com',
      passwordHash: await bcrypt.hash('password123', 12),
      role: 'pharmacy',
      pharmacyId: pharmacyA._id,
    });
    logger.log(`Created user for Pharmacy A: ${userA.email}`);

    // Create Pharmacy B (nearby, has surplus stock)
    const pharmacyB = await pharmacies.create({
      name: 'Demo Pharmacy B',
      phone: '+966500000002',
      village: 'Village B',
      latitude: 24.7236,
      longitude: 46.6853,
      isActive: true,
      location: { type: 'Point', coordinates: [46.6853, 24.7236] },
    });
    logger.log(`Created pharmacy: ${pharmacyB.name}`);

    // Create User for Pharmacy B
    const userB = await users.create({
      name: 'Demo Pharmacy B Owner',
      email: 'pharmacyb@demo.com',
      passwordHash: await bcrypt.hash('password123', 12),
      role: 'pharmacy',
      pharmacyId: pharmacyB._id,
    });
    logger.log(`Created user for Pharmacy B: ${userB.email}`);

    // Expiring medicine in Pharmacy A (expires in 30 days)
    const today = new Date();
    const expiryDate = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);

    await inventory.create({
      pharmacyId: pharmacyA._id,
      medicineId: paracetamol._id,
      quantity: 50,
      lowStockThreshold: 20,
      expiryDate: expiryDate,
    });
    logger.log(`Created expiring inventory in Pharmacy A: ${paracetamol.name} (50 units, expires in 30 days)`);

    // Low stock medicine in Pharmacy A
    await inventory.create({
      pharmacyId: pharmacyA._id,
      medicineId: amoxicillin._id,
      quantity: 5,
      lowStockThreshold: 20,
      expiryDate: new Date(today.getTime() + 180 * 24 * 60 * 60 * 1000), // 6 months
    });
    logger.log(`Created low stock inventory in Pharmacy A: ${amoxicillin.name} (5 units, threshold: 20)`);

    // Surplus stock in Pharmacy B
    await inventory.create({
      pharmacyId: pharmacyB._id,
      medicineId: amoxicillin._id,
      quantity: 100,
      lowStockThreshold: 20,
      expiryDate: new Date(today.getTime() + 180 * 24 * 60 * 60 * 1000), // 6 months
    });
    logger.log(`Created surplus inventory in Pharmacy B: ${amoxicillin.name} (100 units)`);

    logger.log('Demo data seeded successfully!');
    logger.log('');
    logger.log('Test accounts:');
    logger.log('Pharmacy A: pharmacya@demo.com / password123');
    logger.log('Pharmacy B: pharmacyb@demo.com / password123');
  } finally {
    await app.close();
  }
}

void seedDemoData().catch((error: unknown) => {
  logger.error(
    `Demo data seed failed (${error instanceof Error ? error.name : 'unknown error'}).`,
  );
  process.exitCode = 1;
});

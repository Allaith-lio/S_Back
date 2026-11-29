import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import { AppModule } from '../app.module';
import { User } from '../schemas/user.schema';

const logger = new Logger('AdminSeed');

async function seedAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || 'System Administrator';
  if (!email || !password) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be configured');
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('ADMIN_PASSWORD must be no longer than 72 UTF-8 bytes');
  }

  const app = await NestFactory.createApplicationContext(AppModule);
  try {
    const users = app.get<Model<User>>(getModelToken(User.name));
    const existing = await users.findOne({ email }).exec();
    if (existing) {
      if (existing.role !== 'admin') {
        throw new Error('The configured admin email belongs to a non-admin user');
      }
      logger.log('Admin account already exists; no changes made.');
      return;
    }

    await users.create({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'admin',
      pharmacyId: null,
    });
    logger.log('Admin account created.');
  } finally {
    await app.close();
  }
}

void seedAdmin().catch((error: unknown) => {
  logger.error(
    `Admin seed failed (${error instanceof Error ? error.name : 'unknown error'}). Verify database access and ADMIN_* configuration.`,
  );
  process.exitCode = 1;
});

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let connection: mongoose.Connection | undefined;

  beforeEach(async () => {
    connection = mongoose.createConnection();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getConnectionToken())
      .useValue(connection)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app!.getHttpServer())
      .get('/api')
      .expect(200)
      .expect('Hello World!');
  });

  it('requires authentication for inventory and admin endpoints', async () => {
    await request(app!.getHttpServer()).get('/api/inventory').expect(401);
    await request(app!.getHttpServer()).get('/api/admin/pharmacies').expect(401);
  });

  it('validates registration input before accessing persistence', () => {
    return request(app!.getHttpServer())
      .post('/api/auth/register')
      .send({ name: 'Owner' })
      .expect(400);
  });

  afterEach(async () => {
    await app?.close();
    await connection?.close();
  });
});

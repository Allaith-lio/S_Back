import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Connection, Model } from 'mongoose';
import { Pharmacy } from '../schemas/pharmacy.schema';
import { User } from '../schemas/user.schema';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

describe('AuthService', () => {
  const session = {
    withTransaction: jest.fn(),
    endSession: jest.fn().mockResolvedValue(undefined),
  };
  const pharmacies = { create: jest.fn(), exists: jest.fn() };
  const users = {
    exists: jest.fn(),
    create: jest.fn(),
    findOne: jest.fn(),
  };
  const connection = {
    startSession: jest.fn().mockResolvedValue(session),
  };
  const jwtService = {
    signAsync: jest.fn(),
  };
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    session.withTransaction.mockImplementation(
      async (callback: () => Promise<void>) => callback(),
    );
    users.exists.mockResolvedValue(null);
    pharmacies.exists.mockResolvedValue({ _id: 'pharmacy-1' });
    service = new AuthService(
      users as unknown as Model<User>,
      pharmacies as unknown as Model<Pharmacy>,
      connection as unknown as Connection,
      jwtService as unknown as JwtService,
    );
  });

  it('creates a pharmacy owner and hashes the password in one transaction', async () => {
    pharmacies.create.mockImplementation(async ([pharmacy]) => [
      { ...pharmacy, id: 'pharmacy-1', _id: 'pharmacy-1' },
    ]);
    users.create.mockImplementation(async ([user]) => [
      { ...user, id: 'user-1', _id: 'user-1' },
    ]);
    const dto: RegisterDto = {
      name: 'Owner',
      pharmacy_name: 'Owner Pharmacy',
      email: 'owner@example.com',
      password: 'passphrase-123',
      phone: '+962790000000',
      village: 'Amman',
      latitude: 31.95,
      longitude: 35.91,
    };

    await expect(service.register(dto)).resolves.toEqual({
      id: 'user-1',
      name: 'Owner',
      email: 'owner@example.com',
      pharmacy_name: 'Owner Pharmacy',
      pharmacy_id: 'pharmacy-1',
      role: 'pharmacy',
    });

    const createdUser = users.create.mock.calls[0][0][0] as {
      passwordHash: string;
      role: string;
    };
    expect(await bcrypt.compare(dto.password, createdUser.passwordHash)).toBe(
      true,
    );
    expect(createdUser.role).toBe('pharmacy');
    expect(pharmacies.create.mock.calls[0][0][0].location.coordinates).toEqual([
      dto.longitude,
      dto.latitude,
    ]);
    expect(session.withTransaction).toHaveBeenCalledTimes(1);
    expect(session.endSession).toHaveBeenCalledTimes(1);
  });

  it('returns a token only after comparing the stored password hash', async () => {
    const password = 'passphrase-123';
    const passwordHash = await bcrypt.hash(password, 4);
    const user = {
      id: 'user-1',
      role: 'pharmacy',
      pharmacyId: { toString: () => 'pharmacy-1' },
      passwordHash,
    };
    const exec = jest.fn().mockResolvedValue(user);
    const select = jest.fn().mockReturnValue({ exec });
    users.findOne.mockReturnValue({ select });
    jwtService.signAsync.mockResolvedValue('signed-token');
    const dto: LoginDto = { email: 'owner@example.com', password };

    await expect(service.login(dto)).resolves.toEqual({
      access_token: 'signed-token',
      role: 'pharmacy',
    });
    expect(users.findOne).toHaveBeenCalledWith({ email: dto.email });
    expect(select).toHaveBeenCalledWith('+passwordHash');
    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: 'user-1',
      role: 'pharmacy',
      pharmacyId: 'pharmacy-1',
    });
  });

  it('does not issue tokens for deactivated pharmacy accounts', async () => {
    const password = 'passphrase-123';
    const passwordHash = await bcrypt.hash(password, 4);
    const user = {
      id: 'user-1',
      role: 'pharmacy',
      pharmacyId: { toString: () => 'pharmacy-1' },
      passwordHash,
    };
    const exec = jest.fn().mockResolvedValue(user);
    users.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({ exec }),
    });
    pharmacies.exists.mockResolvedValue(null);

    await expect(
      service.login({ email: 'owner@example.com', password }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });
});

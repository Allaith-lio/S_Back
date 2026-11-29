import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Model, Types } from 'mongoose';
import { Pharmacy } from '../../schemas/pharmacy.schema';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const jwtService = { verifyAsync: jest.fn() };
  const pharmacies = { exists: jest.fn() };
  const request = { headers: { authorization: 'Bearer test-token' } };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as ExecutionContext;
  let guard: JwtAuthGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new JwtAuthGuard(
      jwtService as unknown as JwtService,
      pharmacies as unknown as Model<Pharmacy>,
    );
  });

  it('rejects a token for a deactivated pharmacy', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: new Types.ObjectId().toString(),
      role: 'pharmacy',
      pharmacyId: new Types.ObjectId().toString(),
    });
    pharmacies.exists.mockResolvedValue(null);

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('attaches valid pharmacy claims to the request', async () => {
    const payload = {
      sub: new Types.ObjectId().toString(),
      role: 'pharmacy',
      pharmacyId: new Types.ObjectId().toString(),
    };
    jwtService.verifyAsync.mockResolvedValue(payload);
    pharmacies.exists.mockResolvedValue({ _id: payload.pharmacyId });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request).toHaveProperty('user', payload);
  });
});

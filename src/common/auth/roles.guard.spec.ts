import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() };
  const request = { user: { role: 'pharmacy' } };
  const context = {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  let guard: RolesGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  it('rejects pharmacy tokens on admin-only handlers', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('allows the required role', () => {
    request.user.role = 'admin';
    reflector.getAllAndOverride.mockReturnValue(['admin']);

    expect(guard.canActivate(context)).toBe(true);
  });
});

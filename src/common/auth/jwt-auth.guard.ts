import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Pharmacy } from '../../schemas/pharmacy.schema';
import { USER_ROLES } from '../../schemas/user.schema';
import { AuthenticatedRequest, AuthUser } from './auth-user.interface';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @InjectModel(Pharmacy.name)
    private readonly pharmacies: Model<Pharmacy>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const [scheme, token] = authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Bearer token is required');
    }

    let payload: AuthUser;
    try {
      payload = await this.jwtService.verifyAsync<AuthUser>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    if (
      !payload.sub ||
      !USER_ROLES.includes(payload.role) ||
      (payload.role === 'pharmacy' && !payload.pharmacyId)
    ) {
      throw new UnauthorizedException('Invalid or expired token');
    }
    if (
      payload.role === 'pharmacy' &&
      !(await this.pharmacies.exists({
        _id: payload.pharmacyId,
        isActive: true,
      }))
    ) {
      throw new UnauthorizedException('Invalid or expired token');
    }

    request.user = payload;
    return true;
  }
}

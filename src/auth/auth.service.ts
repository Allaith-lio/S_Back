import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { Connection, Model } from 'mongoose';
import { Pharmacy } from '../schemas/pharmacy.schema';
import { User } from '../schemas/user.schema';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

const BCRYPT_ROUNDS = 12;

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Pharmacy.name) private readonly pharmacies: Model<Pharmacy>,
    @InjectConnection() private readonly connection: Connection,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException(
        'Password must be no longer than 72 UTF-8 bytes',
      );
    }

    const email = dto.email.trim().toLowerCase();
    if (await this.users.exists({ email })) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const session = await this.connection.startSession();
    let result: {
      id: string;
      name: string;
      email: string;
      pharmacy_name: string;
      pharmacy_id: string;
      role: 'pharmacy';
    };

    try {
      await session.withTransaction(async () => {
        const [pharmacy] = await this.pharmacies.create(
          [
            {
              name: dto.pharmacy_name,
              phone: dto.phone,
              village: dto.village,
              latitude: dto.latitude,
              longitude: dto.longitude,
              location: {
                type: 'Point',
                coordinates: [dto.longitude, dto.latitude],
              },
            },
          ],
          { session },
        );
        const [user] = await this.users.create(
          [
            {
              name: dto.name,
              email,
              passwordHash,
              role: 'pharmacy',
              pharmacyId: pharmacy._id,
            },
          ],
          { session },
        );
        result = {
          id: user.id,
          name: user.name,
          email: user.email,
          pharmacy_name: pharmacy.name,
          pharmacy_id: pharmacy.id,
          role: 'pharmacy',
        };
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    } finally {
      await session.endSession();
    }

    return result!;
  }

  async login(dto: LoginDto) {
    const user = await this.users
      .findOne({ email: dto.email.trim().toLowerCase() })
      .select('+passwordHash')
      .exec();
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.role === 'pharmacy') {
      const activePharmacy = user.pharmacyId
        ? await this.pharmacies.exists({
            _id: user.pharmacyId,
            isActive: true,
          })
        : null;
      if (!activePharmacy) {
        throw new UnauthorizedException('Invalid email or password');
      }
    }

    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      role: user.role,
      pharmacyId: user.pharmacyId?.toString() ?? null,
    });

    let userData: { name?: string; pharmacy_name?: string; village?: string; phone?: string } = {};
    if (user.role === 'pharmacy' && user.pharmacyId) {
      const pharmacy = await this.pharmacies.findById(user.pharmacyId).exec();
      if (pharmacy) {
        userData = {
          name: user.name,
          pharmacy_name: pharmacy.name,
          village: pharmacy.village,
          phone: pharmacy.phone,
        };
      }
    }

    return { access_token: accessToken, role: user.role, ...userData };
  }
}

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

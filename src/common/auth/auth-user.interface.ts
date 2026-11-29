import { UserRole } from '../../schemas/user.schema';

export interface AuthUser {
  sub: string;
  role: UserRole;
  pharmacyId: string | null;
}

export interface AuthenticatedRequest {
  headers: { authorization?: string };
  user: AuthUser;
}

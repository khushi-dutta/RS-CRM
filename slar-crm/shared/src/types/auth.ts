import { UserRole } from './index';

export interface JwtPayload {
  id: string;
  role: UserRole;
  dealerId: string | null;
  zoneId: string | null;
  name: string;
  tokenVersion?: number;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    role: UserRole;
    name: string;
    dealerId: string | null;
    zoneId: string | null;
    mustChangePassword?: boolean;
  };
}

export interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
  user?: LoginResponse['user'];
}

export interface AuthErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/clients';
import { generateAccessToken, generateRefreshToken } from '../utils/jwt';
import { JwtPayload, LoginResponse, RefreshResponse, UserRole } from '@slar-crm/shared';
import { AuthenticatedRequest } from '../middlewares/auth';
import {
  deleteRefreshToken,
  getRefreshToken,
  getUserSecurityState,
  invalidateUserSessions,
  setRefreshToken,
} from '../services/user-security.service';

// Security: Use the same JWT_SECRET validation as jwt.ts
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET environment variable is not set. Application cannot start.');
}

// Compared when the email is unknown, so that the answer takes as long as for a wrong password
const UNKNOWN_USER_HASH = bcrypt.hashSync('unknown user', 10);

export const login = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body;

    const user = await prisma.user.findUnique({ where: { email } });
    const isMatch = await bcrypt.compare(password, user?.password ?? UNKNOWN_USER_HASH);
    // One answer for every case, so that nobody can find out which emails have an account
    if (!user || !user.isActive || !isMatch) {
      return res.status(401).json({ success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
    }

    const security = await getUserSecurityState(user.id);

    const payload: JwtPayload = {
      id: user.id,
      role: user.role as unknown as UserRole,
      dealerId: user.dealerId,
      zoneId: user.zoneId,
      name: user.name,
      tokenVersion: security.tokenVersion,
    };

    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken();

    // Store refresh token in Redis with 7 days expiry (604800 seconds)
    await setRefreshToken(user.id, refreshToken);

    // Update lastLoginAt
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const response: LoginResponse = {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        role: user.role as unknown as UserRole,
        name: user.name,
        dealerId: user.dealerId,
        zoneId: user.zoneId,
        mustChangePassword: security.mustChangePassword,
      }
    };

    res.json(response);
  } catch (err) {
    next(err);
  }
};

export const refresh = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { refreshToken } = req.body;
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1];

    if (!token || !refreshToken) {
      return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'Missing tokens' } });
    }

    let payload: JwtPayload;
    try {
      payload = jwt.verify(token, JWT_SECRET, { ignoreExpiration: true }) as JwtPayload;
    } catch {
      return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid access token' } });
    }

    const storedToken = await getRefreshToken(payload.id);
    if (!storedToken || storedToken !== refreshToken) {
      return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid refresh token' } });
    }

    // Reload user from DB to verify active status and current role/dealer/zone
    const user = await prisma.user.findUnique({ where: { id: payload.id } });
    if (!user || !user.isActive) {
      await deleteRefreshToken(payload.id);
      return res.status(401).json({ success: false, error: { code: 'ACCOUNT_INACTIVE', message: 'Account is inactive' } });
    }

    const security = await getUserSecurityState(user.id);
    if (security.isDeactivated || (payload.tokenVersion ?? 0) !== security.tokenVersion) {
      await deleteRefreshToken(user.id);
      return res.status(401).json({ success: false, error: { code: 'SESSION_REVOKED', message: 'Session has been revoked' } });
    }

    const nextPayload: JwtPayload = {
      id: user.id,
      role: user.role as unknown as UserRole,
      dealerId: user.dealerId,
      zoneId: user.zoneId,
      name: user.name,
      tokenVersion: security.tokenVersion,
    };

    // Issue new tokens
    const newAccessToken = generateAccessToken(nextPayload);
    const newRefreshToken = generateRefreshToken();

    await setRefreshToken(user.id, newRefreshToken);

    const response: RefreshResponse = {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      user: {
        id: user.id,
        role: user.role as unknown as UserRole,
        name: user.name,
        dealerId: user.dealerId,
        zoneId: user.zoneId,
        mustChangePassword: security.mustChangePassword,
      },
    };

    res.json(response);
  } catch (err) {
    next(err);
  }
};

export const me = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, role: true, dealerId: true, zoneId: true, isActive: true, language: true },
    });
    if (!user || !user.isActive) {
      return res.status(401).json({ success: false, error: { code: 'ACCOUNT_INACTIVE', message: 'Account is inactive' } });
    }
    const security = await getUserSecurityState(user.id);
    res.json({
      success: true,
      data: {
        ...user,
        mustChangePassword: security.mustChangePassword,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const changePassword = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { currentPassword, newPassword } = req.body;

    if (currentPassword === newPassword) {
      return res.status(400).json({
        success: false,
        error: { code: 'SAME_PASSWORD', message: 'New password must be different from your current password' },
      });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      return res.status(401).json({ success: false, error: { code: 'ACCOUNT_INACTIVE', message: 'Account is inactive' } });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect' },
      });
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password: hash },
    });

    // End all previous sessions, clear temporary password flag, and issue fresh tokens for this session
    const security = await invalidateUserSessions(userId, { mustChangePassword: false, isDeactivated: false });

    const nextPayload: JwtPayload = {
      id: user.id,
      role: user.role as unknown as UserRole,
      dealerId: user.dealerId,
      zoneId: user.zoneId,
      name: user.name,
      tokenVersion: security.tokenVersion,
    };

    const accessToken = generateAccessToken(nextPayload);
    const refreshToken = generateRefreshToken();
    await setRefreshToken(user.id, refreshToken);

    res.json({
      success: true,
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        role: user.role as unknown as UserRole,
        name: user.name,
        dealerId: user.dealerId,
        zoneId: user.zoneId,
        mustChangePassword: false,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const logout = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (req.user?.id) {
      await invalidateUserSessions(req.user.id);
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

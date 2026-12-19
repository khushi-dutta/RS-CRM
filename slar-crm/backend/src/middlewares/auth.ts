import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { JwtPayload, UserRole } from '@slar-crm/shared';
import { getUserSecurityState } from '../services/user-security.service';

// Security: Use the same JWT_SECRET validation as jwt.ts
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET environment variable is not set. Application cannot start.');
}

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

const ALLOWED_WITH_TEMP_PASSWORD = new Set(['/change-password', '/logout', '/me', '/refresh']);

export const authenticate = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Missing token' } });
  }

  const token = authHeader.split(' ')[1];
  
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as JwtPayload;
    const security = await getUserSecurityState(decoded.id);

    if (security.isDeactivated || (decoded.tokenVersion ?? 0) !== security.tokenVersion) {
      return res.status(401).json({
        success: false,
        error: { code: 'SESSION_REVOKED', message: 'Session has been invalidated. Please sign in again.' }
      });
    }

    if (security.mustChangePassword) {
      const isAllowedAuthRoute = req.baseUrl === '/api/auth' && ALLOWED_WITH_TEMP_PASSWORD.has(req.path);
      if (!isAllowedAuthRoute) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'PASSWORD_CHANGE_REQUIRED',
            message: 'You must change your temporary password before continuing.'
          }
        });
      }
    }

    req.user = decoded;
    next();
  } catch (err: any) {
    // Provide more specific error messages
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ 
        success: false, 
        error: { code: 'TOKEN_EXPIRED', message: 'Token has expired. Please refresh.' } 
      });
    }
    if (err.name === 'JsonWebTokenError') {
      return res.status(401).json({ 
        success: false, 
        error: { code: 'INVALID_TOKEN', message: 'Invalid token format.' } 
      });
    }
    return res.status(401).json({ 
      success: false, 
      error: { code: 'UNAUTHORIZED', message: 'Authentication failed.' } 
    });
  }
};

export const authorize = (...roles: UserRole[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
    }
    next();
  };
};

/** For what belongs to the whole company, such as the holiday calendar: a dealer's people may not change it. */
export const mainCompanyOnly = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (req.user?.dealerId) {
    return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only the main company can change this' } });
  }
  next();
};

export const dealerScope = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (req.user?.dealerId) {
    if (req.method === 'GET') {
      req.query.dealerId = req.user.dealerId;
    } else if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
      req.body.dealerId = req.user.dealerId;
    }
  }
  next();
};

// Backwards-compatible aliases for older code expecting these names
export const protect = authenticate;
export const restrictTo = (...roles: UserRole[]) => authorize(...roles);

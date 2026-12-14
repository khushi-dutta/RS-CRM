import { Request } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { JwtPayload } from '@slar-crm/shared';

const JWT_SECRET = process.env.JWT_SECRET;

function getClientIpKey(req: Request): string {
  return ipKeyGenerator(req.ip || req.socket?.remoteAddress || '127.0.0.1');
}

function getAuthenticatedOrIpKey(req: Request): string {
  const authedUser = (req as any).user as JwtPayload | undefined;
  if (authedUser?.id) {
    return `user:${authedUser.id}`;
  }

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ') && JWT_SECRET) {
    try {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET) as JwtPayload;
      if (decoded?.id) {
        return `user:${decoded.id}`;
      }
    } catch {
      // Invalid or expired token falls back to IP bucket
    }
  }

  return `ip:${getClientIpKey(req)}`;
}

// Strict rate limiting for login: keyed by email + IP so one user does not lock out a shared office
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 failed attempts per 15 minutes per email+IP
  keyGenerator: (req: Request) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `login:${email}:${getClientIpKey(req)}`;
  },
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many authentication attempts. Please try again in 15 minutes.'
    }
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
});

// Strict rate limiting for other auth endpoints (refresh, change-password)
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  keyGenerator: getAuthenticatedOrIpKey,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many authentication attempts. Please try again in 15 minutes.'
    }
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
});

// Rate limiting for general API endpoints: per user when signed in, else per IP
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute
  keyGenerator: getAuthenticatedOrIpKey,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many API requests. Please slow down.'
    }
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Strict rate limiting for file uploads
export const uploadLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 uploads per minute
  keyGenerator: getAuthenticatedOrIpKey,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_UPLOADS',
      message: 'Too many file uploads. Please wait before uploading more files.'
    }
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiting for payment operations
export const paymentLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20, // 20 payment operations per minute
  keyGenerator: getAuthenticatedOrIpKey,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many payment requests. Please try again shortly.'
    }
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiting for chatbot (prevent abuse)
export const chatbotLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 messages per minute
  keyGenerator: getAuthenticatedOrIpKey,
  message: {
    success: false,
    error: {
      code: 'TOO_MANY_MESSAGES',
      message: 'Too many messages. Please slow down.'
    }
  },
  standardHeaders: true,
  legacyHeaders: false,
});

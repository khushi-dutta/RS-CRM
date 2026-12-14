import { Router } from 'express';
import { body } from 'express-validator';
import { login, refresh, logout, changePassword, me } from '../controllers/auth.controller';
import { validate } from '../middlewares/validate';
import { authenticate } from '../middlewares/auth';
import { authLimiter, loginLimiter } from '../middlewares/rateLimiter';

const router = Router();

router.post('/login', loginLimiter, [
  // Not normalizeEmail: it strips the dots from Gmail addresses, so those accounts were never found
  body('email').isString().trim().toLowerCase().isEmail(),
  body('password').notEmpty().isString(),
  validate
], login);

router.post('/refresh', authLimiter, [
  body('refreshToken').notEmpty().isString(),
  validate
], refresh);

router.get('/me', authenticate, me);

router.post('/change-password', authenticate, authLimiter, [
  body('currentPassword').notEmpty().isString(),
  body('newPassword')
    .isString()
    .isLength({ min: 8 })
    .withMessage('New password must be at least 8 characters')
    .matches(/[A-Za-z]/)
    .withMessage('New password must contain at least one letter')
    .matches(/[0-9]/)
    .withMessage('New password must contain at least one number'),
  validate
], changePassword);

router.post('/logout', authenticate, logout);

export default router;

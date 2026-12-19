import { Router } from 'express';
import { authenticate } from '../middlewares/auth';
import { listUsers, updateUserPreferences, getUserPreferences } from '../controllers/user.controller';

const router = Router();

// Everybody may list their colleagues, so that anyone can assign a task. Contact details only for leaders.
router.get('/', authenticate, listUsers);

router.get(
  '/me/preferences',
  authenticate,
  getUserPreferences
);

router.put(
  '/me/preferences',
  authenticate,
  updateUserPreferences
);

export default router;

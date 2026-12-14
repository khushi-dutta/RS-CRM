import { Router } from 'express';
import { UserRole } from '@slar-crm/shared';
import { getSetting, updateSetting, getAllSettings } from '../controllers/system-setting.controller';
import { authenticate, authorize } from '../middlewares/auth';

const router = Router();

router.use(authenticate); // Ensure user is authenticated

router.get('/', getAllSettings);
router.route('/:key')
  .get(getSetting)
  .post(authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), updateSetting)
  .put(authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), updateSetting);

export default router;

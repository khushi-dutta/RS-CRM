import { Router } from 'express';
import { UserRole } from '@slar-crm/shared';
import { getHolidays, createHoliday, deleteHoliday } from '../controllers/holiday.controller';
import { authenticate, authorize } from '../middlewares/auth';

const router = Router();

router.use(authenticate);

router.get('/', getHolidays);
router.post('/', authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), createHoliday);
router.delete('/:id', authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), deleteHoliday);

export default router;

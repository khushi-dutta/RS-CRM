import { Router } from 'express';
import { UserRole } from '@slar-crm/shared';
import { getHolidays, createHoliday, deleteHoliday } from '../controllers/holiday.controller';
import { authenticate, authorize, mainCompanyOnly } from '../middlewares/auth';

const router = Router();

router.use(authenticate);

router.get('/', getHolidays);
router.post('/', authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), mainCompanyOnly, createHoliday);
router.delete('/:id', authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), mainCompanyOnly, deleteHoliday);

export default router;

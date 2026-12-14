import { Router } from 'express';
import { UserRole } from '@slar-crm/shared';
import { calculatePayroll } from '../controllers/payroll.controller';
import { authenticate, authorize } from '../middlewares/auth';

const router = Router();

router.use(authenticate);
router.use(authorize(UserRole.ADMIN, UserRole.ACCOUNTANT));

router.get('/', calculatePayroll);

export default router;

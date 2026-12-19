import { Router } from 'express';
import { UserRole } from '@slar-crm/shared';
import { markAttendance, getAttendanceMatrix, recordAttendanceStatus } from '../controllers/attendance.controller';
import { authenticate, authorize } from '../middlewares/auth';

const router = Router();

router.use(authenticate);

router.post('/mark', markAttendance);
router.post(
  '/record',
  authorize(UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.DEALER_ADMIN),
  recordAttendanceStatus
);
router.get(
  '/matrix',
  authorize(UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.ACCOUNTANT, UserRole.DEALER_ADMIN),
  getAttendanceMatrix
);

export default router;

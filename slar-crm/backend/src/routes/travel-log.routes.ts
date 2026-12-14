import { Router } from 'express';
import { UserRole } from '@slar-crm/shared';
import { 
  submitTravelLog, 
  getTravelLogs, 
  updateTravelLogStatus, 
  bulkUpdateStatus, 
  deleteTravelLog,
  updateSegmentStatus
} from '../controllers/travel-log.controller';
import { authenticate, authorize } from '../middlewares/auth';

const router = Router();

router.use(authenticate); // Ensure user is authenticated

router.route('/')
  .post(submitTravelLog)
  .get(getTravelLogs);

router.post('/bulk-approve', authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), bulkUpdateStatus);

router.route('/:id')
  .patch(authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), updateTravelLogStatus)
  .delete(deleteTravelLog);

router.patch('/:id/segment/:index', authorize(UserRole.ADMIN, UserRole.ACCOUNTANT), updateSegmentStatus);

export default router;

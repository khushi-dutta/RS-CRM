import { Router } from 'express';
import { getMyCustomers, getMyDispatches, handleConfirmDispatch, completeInstallation, getMyRoute } from '../controllers/installation.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';

const router = Router();

router.get('/my-customers', authenticate, authorize(UserRole.INSTALLATION, UserRole.ADMIN), getMyCustomers);
router.get('/my-route', authenticate, authorize(UserRole.INSTALLATION, UserRole.ADMIN), getMyRoute);
router.get('/dispatches', authenticate, authorize(UserRole.INSTALLATION, UserRole.ADMIN, UserRole.PROJECT_HEAD), getMyDispatches);
router.post('/dispatches/:dispatchId/confirm', authenticate, authorize(UserRole.INSTALLATION, UserRole.ADMIN, UserRole.PROJECT_HEAD), handleConfirmDispatch);
router.post('/:customerId/complete', authenticate, authorize(UserRole.INSTALLATION, UserRole.ADMIN), completeInstallation);

export default router;

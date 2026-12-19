import { Router } from 'express';
import { assignDocumentation, handleCancelCustomer, listCustomers, getCustomerById, updateCustomer } from '../controllers/customer.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';

const router = Router();

router.get('/', authenticate, listCustomers);
router.get('/:id', authenticate, getCustomerById);
router.patch('/:id', authenticate, updateCustomer);

router.patch(
  '/:id/assign-documentation',
  authenticate,
  authorize(UserRole.ADMIN, UserRole.PROJECT_HEAD),
  assignDocumentation
);

router.post(
  '/:id/cancel',
  authenticate,
  authorize(UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.DEALER_ADMIN),
  handleCancelCustomer
);

export default router;

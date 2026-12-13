import { Router } from 'express';
import { authenticate, authorize } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';
import {
  handleCloseDeal,
  handlePreviewDeal,
  getInvoice,
  getCustomerInvoices,
  sendInvoice,
  downloadInvoicePDF,
} from '../controllers/invoice.controller';

const router = Router();
router.use(authenticate);

// Deal close (salesperson / admin)
const DEAL_CLOSERS = [UserRole.SALESPERSON, UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.DEALER_ADMIN];
router.post('/close-deal', authorize(...DEAL_CLOSERS), handleCloseDeal);
router.post('/close-deal/preview', authorize(...DEAL_CLOSERS), handlePreviewDeal);

// Invoice management
router.get('/customer/:customerId', getCustomerInvoices);
router.get('/:id', getInvoice);
router.get('/:id/pdf', downloadInvoicePDF);
router.post('/:id/send', sendInvoice);

export default router;

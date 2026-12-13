import { Router } from 'express';
import { createLead, bulkUploadLeads, exportLeads, listLeads, getLead, updateLead, addCallLog } from '../controllers/lead.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { validate } from '../middlewares/validate';
import { SALES_ROLES } from '../utils/access';
import { body } from 'express-validator';
import multer from 'multer';

const upload = multer({ storage: multer.memoryStorage() });
const router = Router();

router.use(authenticate, authorize(...SALES_ROLES));

router.get('/', listLeads);
router.get('/export/csv', exportLeads);
router.get('/:id', getLead);

router.post('/', createLead);
router.post('/bulk-upload', upload.single('file'), bulkUploadLeads);
router.patch('/:id', updateLead);

router.post('/:id/call-log', [
  body('callType').isIn(['INBOUND', 'OUTBOUND']),
  body('disposition').notEmpty(),
  validate
], addCallLog);

// A lead becomes a customer only through POST /api/invoices/close-deal.

export default router;

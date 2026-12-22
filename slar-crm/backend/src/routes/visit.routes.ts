import { Router } from 'express';
import { checkInVisit, checkInStatus, listVisits, scheduleVisit, getVisit, rescheduleVisit, cancelVisit, getMyRoute, getCalendar, getVisitForm, updateVisitForm, completeVisit, recordVisitOutcome, uploadDocuments, getSalesDashboardStats } from '../controllers/visit.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { SALES_ROLES, VISIT_SCHEDULERS } from '../utils/access';
import { validate } from '../middlewares/validate';
import { UserRole } from '@slar-crm/shared';
import multer from 'multer';
import { body } from 'express-validator';

const router = Router();
const upload = multer({ storage: multer.memoryStorage() });

router.use(authenticate);

// The people who go on visits, or run the dealer whose visits they are
const VISITORS = [UserRole.SALESPERSON, UserRole.ADMIN, UserRole.DEALER_ADMIN];

// List, Schedules & Top-level Operations
router.get('/', listVisits);
router.post('/', authorize(...VISIT_SCHEDULERS), scheduleVisit);
router.get('/my-route', authorize(UserRole.SALESPERSON, UserRole.ADMIN, UserRole.DEALER_ADMIN), getMyRoute);
// These figures are about leads too, so only the roles that work on leads get them
router.get('/dashboard-stats', authorize(...SALES_ROLES), getSalesDashboardStats);
router.get('/calendar', getCalendar);

// Single Visit Operations
router.get('/:id', getVisit);
// Whoever may book a visit may also move or cancel it
router.patch('/:id', authorize(...VISIT_SCHEDULERS), rescheduleVisit);
router.delete('/:id', authorize(...VISIT_SCHEDULERS), cancelVisit);

// Forms, Completions & Media
router.get('/:id/form', authorize(...VISITORS), getVisitForm);
router.put('/:id/form', authorize(...VISITORS), updateVisitForm);
router.post('/:id/complete', authorize(...VISITORS), completeVisit);
router.post('/:id/outcome', authorize(...VISITORS), recordVisitOutcome);

router.post('/:id/documents', authorize(...VISITORS), 
  upload.fields([
    { name: 'aadhaar_front', maxCount: 1 },
    { name: 'aadhaar_back', maxCount: 1 },
    { name: 'electricity_bill', maxCount: 1 },
    { name: 'site_photos', maxCount: 10 }
  ]), uploadDocuments);

// Original geo proximity flows
router.post('/:id/checkin', authorize(...VISITORS), [
  body('lat').isNumeric(),
  body('lng').isNumeric(),
  validate
], checkInVisit);

router.get('/:id/checkin-status', checkInStatus);

export default router;

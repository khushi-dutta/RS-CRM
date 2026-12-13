import { Router } from 'express';
import { getSiteSurvey, saveSiteSurvey } from '../controllers/site-survey.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';

const router = Router();

// Sending a survey again corrects it, as long as the parts have not been dispatched
router.post('/', authenticate, authorize(UserRole.INSTALLATION, UserRole.ADMIN), saveSiteSurvey);
router.get('/:customerId', authenticate, authorize(UserRole.INSTALLATION, UserRole.ADMIN, UserRole.PROJECT_HEAD), getSiteSurvey);

export default router;

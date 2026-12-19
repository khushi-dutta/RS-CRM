import { Router } from 'express';
import { authenticate, authorize } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';
import * as dealerController from '../controllers/dealer.controller';

const router = Router();

router.use(authenticate);

// General dealer staff open the overview and need the company's name
router.get('/dashboard', authorize(UserRole.DEALER_ADMIN, UserRole.DEALER_STAFF), dealerController.getDashboard);
router.get('/settings', authorize(UserRole.DEALER_ADMIN, UserRole.DEALER_STAFF), dealerController.getSettings);

// Only DEALER_ADMIN can access the dealer administration routes
router.use(authorize(UserRole.DEALER_ADMIN));

router.get('/team', dealerController.getTeam);
router.post('/team', dealerController.createTeamMember);
router.put('/team/:id', dealerController.updateTeamMember);
router.delete('/team/:id', dealerController.deactivateTeamMember);
router.post('/team/:id/reset-password', dealerController.resetTeamMemberPassword);

router.put('/settings', dealerController.updateSettings);

export default router;

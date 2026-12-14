import { Router } from 'express';
import { UserRole } from '@slar-crm/shared';
import { teamHierarchyController } from '../controllers/team-hierarchy.controller';
import { authenticate, authorize } from '../middlewares/auth';

const router = Router();

// Apply authentication middleware to all routes
router.use(authenticate);

// Full team tree (managers only; dealer-scoped in controller)
router.get(
  '/hierarchy/tree',
  authorize(UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.DEALER_ADMIN),
  teamHierarchyController.getFullTree.bind(teamHierarchyController)
);

// Check supervision relationship (managers only; dealer-scoped in controller)
router.get(
  '/hierarchy/check-supervision',
  authorize(UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.DEALER_ADMIN),
  teamHierarchyController.checkSupervision.bind(teamHierarchyController)
);

// Team hierarchy management routes
router.post(
  '/hierarchy/update',
  authorize(UserRole.ADMIN),
  teamHierarchyController.updateHierarchy.bind(teamHierarchyController)
);

router.get('/hierarchy/:userId/structure', teamHierarchyController.getTeamStructure.bind(teamHierarchyController));
router.get('/hierarchy/:userId/reports', teamHierarchyController.getDirectReports.bind(teamHierarchyController));
router.get('/hierarchy/:userId/ancestors', teamHierarchyController.getAncestors.bind(teamHierarchyController));
router.get('/hierarchy/:userId/siblings', teamHierarchyController.getSiblings.bind(teamHierarchyController));
router.get('/hierarchy/:userId/descendants', teamHierarchyController.getDescendants.bind(teamHierarchyController));

export default router;

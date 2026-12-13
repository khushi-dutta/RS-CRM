import { Router } from 'express';
import { listZones, createZone, updateZone, deleteZone, getZoneSalespersons } from '../controllers/zone.controller';
import { authenticate, authorize } from '../middlewares/auth';
import { validate } from '../middlewares/validate';
import { body } from 'express-validator';
import { UserRole } from '@slar-crm/shared';
import { SALES_ROLES } from '../utils/access';

const router = Router();

router.use(authenticate);

// Anyone who assigns or filters leads needs the list of zones
router.get('/', authorize(...SALES_ROLES), listZones);

// Only ADMIN can manage zones
router.use(authorize(UserRole.ADMIN));

router.post('/', [
  body('name').notEmpty().withMessage('Zone name is required'),
  body('coordinates').isArray().withMessage('Coordinates must be an array of [lat, lng] pairs'),
  validate
], createZone);

router.put('/:id', validate, updateZone);
router.delete('/:id', deleteZone);
router.get('/:id/salespersons', getZoneSalespersons);

export default router;

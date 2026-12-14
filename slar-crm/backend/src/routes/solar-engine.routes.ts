import { Router } from 'express';
import { authenticate, authorize } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';
import {
  sizeSystem,
  calculateFull,
  listPanels,
  listInverters,
  getSubsidySlabs,
  updateSubsidySlabs,
  shadingReport,
  sunPosition,
  getProposalConfig,
} from '../services/solar-engine/solar-engine.controller';

const router = Router();

router.use(authenticate);

// Public (any authenticated user) — Sales/Calling staff needs to calculate on the fly
router.post('/size', sizeSystem);
router.post('/calculate', calculateFull);
router.get('/panels', listPanels);
router.get('/inverters', listInverters);
router.get('/proposal-config', getProposalConfig);
router.get('/subsidy-slabs', getSubsidySlabs);

// Shadow simulation (runs on server for PDF generation — results cached 24hr in Redis)
router.post('/shading-report', shadingReport);
router.get('/sun-position', sunPosition);  // quick sun position query for UI

router.put('/subsidy-slabs', authorize(UserRole.ADMIN), updateSubsidySlabs);

export default router;

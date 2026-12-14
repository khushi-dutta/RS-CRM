import { Router } from 'express';
import multer from 'multer';
import { authenticate, authorize } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';
import {
  listConfigPanels, upsertConfigPanel, deleteConfigPanel, importConfigPanels,
  listConfigInverters, upsertConfigInverter, deleteConfigInverter,
  getPricing, updatePricing,
  getSubsidyConfig, updateSubsidyConfig,
  getTemplateConfig, updateTemplateConfig,
} from '../controllers/solar-config.controller';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
router.use(authenticate, authorize(UserRole.ADMIN));

// Panels
router.get('/panels', listConfigPanels);
router.post('/panels', upsertConfigPanel);
router.post('/panels/import', upload.single('file'), importConfigPanels);
router.delete('/panels/:id', deleteConfigPanel);

// Inverters
router.get('/inverters', listConfigInverters);
router.post('/inverters', upsertConfigInverter);
router.delete('/inverters/:id', deleteConfigInverter);

// Pricing defaults
router.get('/pricing', getPricing);
router.patch('/pricing', updatePricing);

// Subsidy slabs
router.get('/subsidy', getSubsidyConfig);
router.patch('/subsidy', updateSubsidyConfig);

// Proposal template
router.get('/template', getTemplateConfig);
router.patch('/template', updateTemplateConfig);

export default router;

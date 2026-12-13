import { Router } from 'express';
import { getBOM } from '../controllers/bom.controller';
import { authenticate } from '../middlewares/auth';

const router = Router();

router.get('/:customerId', authenticate, getBOM);

export default router;

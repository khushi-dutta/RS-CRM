import { Router } from 'express';
import { authenticate } from '../middlewares/auth';
import { saveProject, loadProject } from '../controllers/solar-project.controller';

const router = Router();

// Protect all project routes
router.use(authenticate);

// POST /api/solar-projects - Create or Update a project
router.post('/', saveProject);

// GET /api/solar-projects/:id - Load a specific project
router.get('/:id', loadProject);

export default router;

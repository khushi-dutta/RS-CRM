import { Router } from 'express';
import { authenticate } from '../middlewares/auth';
import { saveProject, loadProject, listProjects } from '../controllers/solar-project.controller';

const router = Router();

// Protect all project routes
router.use(authenticate);

// POST /api/solar-projects - Create or Update a project
router.post('/', saveProject);

// GET /api/solar-projects?leadId= - List the designs of a lead, or the user's own
router.get('/', listProjects);

// GET /api/solar-projects/:id - Load a specific project
router.get('/:id', loadProject);

export default router;

import { Request, Response } from 'express';
import { publicError } from '../utils/server-error';
import { prisma } from '../lib/clients';

export const saveProject = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ success: false, error: { message: 'Unauthorized' } });

    const { id, draftId, name, lat, lng, designData } = req.body;

    // Validate
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !designData) {
      return res.status(400).json({ success: false, error: { message: 'lat, lng, and designData are required' } });
    }

    if (id != null && typeof id !== 'string') {
      return res.status(400).json({ success: false, error: { message: 'Invalid project ID' } });
    }

    // A client-generated draft ID lets a retry find a project created before a response was lost.
    if (draftId !== undefined && (typeof draftId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(draftId))) {
      return res.status(400).json({ success: false, error: { message: 'Invalid draft ID' } });
    }
    const projectId = id || draftId;
    const existing = projectId ? await prisma.solarProject.findUnique({ where: { id: projectId } }) : null;
    if (id && !existing) {
      return res.status(404).json({ success: false, error: { message: 'Project not found' } });
    }

    let project;
    if (existing) {
      if (existing.createdById !== userId) {
        return res.status(403).json({ success: false, error: { message: 'Forbidden: You do not own this project' } });
      }

      project = await prisma.solarProject.update({
        where: { id: existing.id },
        data: {
          name: name || existing.name,
          lat,
          lng,
          designData,
        }
      });
    } else {
      // Create new project
      project = await prisma.solarProject.create({
        data: {
          ...(draftId ? { id: draftId } : {}),
          name: name || `Untitled Project - ${new Date().toLocaleDateString()}`,
          lat,
          lng,
          designData,
          createdById: userId,
        }
      });
    }

    res.json({ success: true, data: { project } });
  } catch (error: any) {
    console.error('Failed to save solar project:', error);
    res.status(500).json({ success: false, error: { message: publicError(error).message } });
  }
};

export const loadProject = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ success: false, error: { message: 'Unauthorized' } });

    const { id } = req.params;

    const project = await prisma.solarProject.findUnique({
      where: { id }
    });

    if (!project) {
      return res.status(404).json({ success: false, error: { message: 'Project not found' } });
    }

    if (project.createdById !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Forbidden: You do not own this project' } });
    }

    res.json({ success: true, data: { project } });
  } catch (error: any) {
    console.error('Failed to load solar project:', error);
    res.status(500).json({ success: false, error: { message: publicError(error).message } });
  }
};

import { Request, Response } from 'express';
import { publicError } from '../utils/server-error';
import { prisma } from '../lib/clients';

export const saveProject = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ success: false, error: { message: 'Unauthorized' } });

    const { id, name, lat, lng, designData } = req.body;

    // Validate
    if (!lat || !lng || !designData) {
      return res.status(400).json({ success: false, error: { message: 'lat, lng, and designData are required' } });
    }

    let project;

    if (id) {
      // Update existing project
      const existing = await prisma.solarProject.findUnique({ where: { id } });
      if (!existing) {
        return res.status(404).json({ success: false, error: { message: 'Project not found' } });
      }
      if (existing.createdById !== userId) {
        return res.status(403).json({ success: false, error: { message: 'Forbidden: You do not own this project' } });
      }

      project = await prisma.solarProject.update({
        where: { id },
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

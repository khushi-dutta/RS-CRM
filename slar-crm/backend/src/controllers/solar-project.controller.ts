import { NextFunction, Request, Response } from 'express';
import { JwtPayload } from '@slar-crm/shared';
import { prisma } from '../lib/clients';
import { findLeadForUser, HttpError, SALES_ROLES } from '../utils/access';

const userOf = (req: Request) => (req as any).user as JwtPayload;

/** The lead a design was made for is kept inside the design. Only the server sets it, after checking access. */
const leadIdOf = (project: { designData: unknown }): string | null =>
  (project.designData as { leadId?: string } | null)?.leadId ?? null;

async function assertSalesLead(user: JwtPayload, leadId: string) {
  if (!SALES_ROLES.includes(user.role)) throw new HttpError(403, 'FORBIDDEN', 'You cannot open designs of this lead');
  await findLeadForUser(user, leadId);
}

/** A design can be used by whoever made it, and by the sales people who work on its lead. */
async function findProjectForUser(user: JwtPayload, id: string) {
  const project = await prisma.solarProject.findUnique({ where: { id } });
  if (!project) throw new HttpError(404, 'NOT_FOUND', 'Design not found');
  if (project.createdById === user.id) return project;
  const leadId = leadIdOf(project);
  if (!leadId) throw new HttpError(403, 'FORBIDDEN', 'This design belongs to someone else');
  await assertSalesLead(user, leadId);
  return project;
}

export const saveProject = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = userOf(req);
    const { id, leadId, name, lat, lng, designData } = req.body;

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !designData || typeof designData !== 'object' || Array.isArray(designData)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'lat, lng, and designData are required');
    }
    if (leadId != null && typeof leadId !== 'string') throw new HttpError(400, 'VALIDATION_ERROR', 'leadId is not valid');

    const existing = id ? await findProjectForUser(user, id) : null;
    const linkedLead = (existing && leadIdOf(existing)) || leadId || null;
    if (linkedLead && !(existing && leadIdOf(existing))) await assertSalesLead(user, linkedLead);

    const data = { lat, lng, designData: { ...designData, leadId: linkedLead } };
    const project = existing
      ? await prisma.solarProject.update({ where: { id: existing.id }, data: { ...data, name: name || existing.name } })
      : await prisma.solarProject.create({
          data: { ...data, name: name || `Untitled design - ${new Date().toLocaleDateString('en-IN')}`, createdById: user.id },
        });

    res.json({ success: true, data: { project: { id: project.id, name: project.name, updatedAt: project.updatedAt } } });
  } catch (err) {
    next(err);
  }
};

export const loadProject = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const project = await findProjectForUser(userOf(req), req.params.id);
    res.json({ success: true, data: { project } });
  } catch (err) {
    next(err);
  }
};

/** The designs of one lead, or the user's own when no lead is given. Newest first. */
export const listProjects = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = userOf(req);
    const leadId = typeof req.query.leadId === 'string' ? req.query.leadId : null;
    if (leadId) await assertSalesLead(user, leadId);
    const projects = await prisma.solarProject.findMany({
      where: leadId ? { designData: { path: ['leadId'], equals: leadId } } : { createdById: user.id },
      select: { id: true, name: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    });
    res.json({ success: true, data: projects });
  } catch (err) {
    next(err);
  }
};

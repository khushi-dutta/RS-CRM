import { Response } from 'express';
import { UserRole } from '@slar-crm/shared';
import { AuthenticatedRequest } from '../middlewares/auth';
import { prisma } from '../lib/clients';
import { teamHierarchyService, HierarchyChange } from '../services/team-hierarchy.service';
import { HttpError } from '../utils/access';

const MANAGER_ROLES = new Set<string>([UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.DEALER_ADMIN]);

async function assertHierarchyReadAccess(actor: AuthenticatedRequest['user'], targetUserId: string) {
  if (!actor) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, dealerId: true },
  });
  if (!target) throw new HttpError(404, 'NOT_FOUND', 'User not found');

  if (actor.dealerId && target.dealerId !== actor.dealerId) {
    throw new HttpError(403, 'FORBIDDEN', 'Cannot view hierarchy outside your dealer');
  }

  if (MANAGER_ROLES.has(actor.role) || actor.id === targetUserId) {
    return;
  }

  const isSup = await teamHierarchyService.isSupervisor(actor.id, targetUserId);
  if (!isSup) {
    throw new HttpError(403, 'FORBIDDEN', 'Insufficient permissions to view this hierarchy');
  }
}

export class TeamHierarchyController {
  /**
   * Update team hierarchy (drag-and-drop operations)
   * POST /api/team/hierarchy/update
   */
  async updateHierarchy(req: AuthenticatedRequest, res: Response) {
    try {
      const change: HierarchyChange = req.body;

      if (!change.userId || !change.action) {
        return res.status(400).json({
          success: false,
          error: 'userId and action are required'
        });
      }

      if (req.user?.dealerId) {
        const target = await prisma.user.findUnique({ where: { id: change.userId }, select: { dealerId: true } });
        if (!target || target.dealerId !== req.user.dealerId) {
          return res.status(403).json({ success: false, error: 'Cannot modify hierarchy outside your dealer' });
        }
        if (change.newSupervisorId) {
          const sup = await prisma.user.findUnique({ where: { id: change.newSupervisorId }, select: { dealerId: true } });
          if (!sup || sup.dealerId !== req.user.dealerId) {
            return res.status(403).json({ success: false, error: 'Supervisor must belong to your dealer' });
          }
        }
      }

      const result = await teamHierarchyService.updateHierarchyAndBroadcast(change);

      if (result.success) {
        res.json({
          success: true,
          message: 'Hierarchy updated successfully'
        });
      } else {
        res.status(400).json(result);
      }
    } catch (error) {
      console.error('Error in updateHierarchy:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error'
      });
    }
  }

  /**
   * Get full team tree for visualization
   * GET /api/team/hierarchy/tree
   */
  async getFullTree(req: AuthenticatedRequest, res: Response) {
    try {
      const dealerScope = req.user?.dealerId ?? undefined;
      const tree = await teamHierarchyService.getFullTeamTree(dealerScope);
      res.json({ success: true, data: tree });
    } catch (error) {
      console.error('Error in getFullTree:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }

  /**
   * Get team structure for a user
   * GET /api/team/hierarchy/:userId/structure
   */
  async getTeamStructure(req: AuthenticatedRequest, res: Response) {
    try {
      const { userId } = req.params;
      if (!userId) {
        return res.status(400).json({ success: false, error: 'userId is required' });
      }
      await assertHierarchyReadAccess(req.user, userId);

      const structure = await teamHierarchyService.getTeamStructure(userId);
      res.json({ success: true, data: structure });
    } catch (error: any) {
      if (error instanceof HttpError) return res.status(error.statusCode).json({ success: false, error: error.message });
      console.error('Error in getTeamStructure:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }

  /**
   * Get direct reports for a user
   * GET /api/team/hierarchy/:userId/reports
   */
  async getDirectReports(req: AuthenticatedRequest, res: Response) {
    try {
      const { userId } = req.params;
      if (!userId) {
        return res.status(400).json({ success: false, error: 'userId is required' });
      }
      await assertHierarchyReadAccess(req.user, userId);

      const reports = await teamHierarchyService.getDirectReports(userId);
      res.json({ success: true, data: reports });
    } catch (error: any) {
      if (error instanceof HttpError) return res.status(error.statusCode).json({ success: false, error: error.message });
      console.error('Error in getDirectReports:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }

  /**
   * Get ancestors (supervisors) for a user
   * GET /api/team/hierarchy/:userId/ancestors
   */
  async getAncestors(req: AuthenticatedRequest, res: Response) {
    try {
      const { userId } = req.params;
      if (!userId) {
        return res.status(400).json({ success: false, error: 'userId is required' });
      }
      await assertHierarchyReadAccess(req.user, userId);

      const ancestors = await teamHierarchyService.getAncestors(userId);
      res.json({ success: true, data: ancestors });
    } catch (error: any) {
      if (error instanceof HttpError) return res.status(error.statusCode).json({ success: false, error: error.message });
      console.error('Error in getAncestors:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }

  /**
   * Get siblings for a user
   * GET /api/team/hierarchy/:userId/siblings
   */
  async getSiblings(req: AuthenticatedRequest, res: Response) {
    try {
      const { userId } = req.params;
      await assertHierarchyReadAccess(req.user, userId);
      const siblings = await teamHierarchyService.getSiblings(userId);
      res.json({ success: true, data: siblings });
    } catch (error: any) {
      if (error instanceof HttpError) return res.status(error.statusCode).json({ success: false, error: error.message });
      console.error('Error in getSiblings:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }

  /**
   * Get descendants for a user
   * GET /api/team/hierarchy/:userId/descendants
   */
  async getDescendants(req: AuthenticatedRequest, res: Response) {
    try {
      const { userId } = req.params;
      await assertHierarchyReadAccess(req.user, userId);
      const descendants = await teamHierarchyService.getDescendants(userId);
      res.json({ success: true, data: descendants });
    } catch (error: any) {
      if (error instanceof HttpError) return res.status(error.statusCode).json({ success: false, error: error.message });
      console.error('Error in getDescendants:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }

  /**
   * Check if user A supervises user B
   * GET /api/team/hierarchy/check-supervision?supervisor=:supervisorId&subordinate=:subordinateId
   */
  async checkSupervision(req: AuthenticatedRequest, res: Response) {
    try {
      const { supervisor, subordinate } = req.query;

      if (!supervisor || !subordinate) {
        return res.status(400).json({
          success: false,
          error: 'supervisor and subordinate parameters are required'
        });
      }

      if (req.user?.dealerId) {
        const [sup, sub] = await Promise.all([
          prisma.user.findUnique({ where: { id: String(supervisor) }, select: { dealerId: true } }),
          prisma.user.findUnique({ where: { id: String(subordinate) }, select: { dealerId: true } }),
        ]);
        if (!sup || !sub || sup.dealerId !== req.user.dealerId || sub.dealerId !== req.user.dealerId) {
          return res.status(403).json({ success: false, error: 'Cannot check supervision outside your dealer' });
        }
      }

      const isSupervisor = await teamHierarchyService.isSupervisor(
        supervisor as string,
        subordinate as string
      );

      res.json({
        success: true,
        data: {
          isSupervisor,
          supervisorId: supervisor,
          subordinateId: subordinate
        }
      });
    } catch (error) {
      console.error('Error in checkSupervision:', error);
      res.status(500).json({
        success: false,
        error: 'Internal server error'
      });
    }
  }
}

export const teamHierarchyController = new TeamHierarchyController();

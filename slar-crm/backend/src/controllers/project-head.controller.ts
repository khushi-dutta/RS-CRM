import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth';
import { prisma } from '../lib/clients';
import { HttpError, assertNotCancelled, findCustomerForUser } from '../utils/access';
import { ensureChecklist } from '../services/fulfilment.service';
import {
  addCustomerNote, getBoard, getOpenEscalations, getRevenue, getTeamStats, resolveCustomerEscalation,
} from '../services/project-head.service';

/** Sends what the function returns; errors go to the global error handler. */
const reply = (load: (req: AuthenticatedRequest) => Promise<unknown>) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await load(req) });
    } catch (err) { next(err); }
  };

export const getKanban = reply((req) => getBoard(req.user!));
export const getEscalations = reply((req) => getOpenEscalations(req.user!));
export const getTeamPerformance = reply((req) => getTeamStats(req.user!));
export const getReports = reply(async (req) => ({ revenue: await getRevenue(req.user!) }));
export const addNote = reply((req) => addCustomerNote(req.user!, req.params.id, req.body));
export const resolveEscalation = reply((req) => resolveCustomerEscalation(req.user!, req.params.id, req.body));

// -- CUSTOMER PROGRESS --
export const getCustomerProgress = reply(async (req) => {
  const customer = await findCustomerForUser(req.user!, req.params.id);
  const events = await prisma.timelineEvent.findMany({
    where: { customerId: customer.id },
    orderBy: { createdAt: 'asc' },
    include: { performer: { select: { name: true } } },
  });
  return events.map(({ performer, ...event }, i) => {
    const following = events[i + 1];
    return {
      ...event,
      by: performer?.name ?? null,
      daysToNext: following ? Math.floor((following.createdAt.getTime() - event.createdAt.getTime()) / 86400000) : null,
    };
  });
});

// -- REASSIGN --
const ASSIGNMENTS: Record<string, { role: string; label: string }> = {
  assignedSalesperson: { role: 'SALESPERSON', label: 'Sales' },
  assignedDocumentation: { role: 'DOCUMENTATION', label: 'Documentation' },
  assignedInstallation: { role: 'INSTALLATION', label: 'Installation' },
  assignedAccountant: { role: 'ACCOUNTANT', label: 'Finance' },
};

export const reassignRole = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { customerId, roleType, newUserId } = req.body;
    const assignment = Object.prototype.hasOwnProperty.call(ASSIGNMENTS, roleType) ? ASSIGNMENTS[roleType] : null;
    if (!assignment || typeof customerId !== 'string' || typeof newUserId !== 'string') {
      throw new HttpError(400, 'INVALID_ASSIGNMENT', 'Choose the customer, the role and the new team member');
    }

    const customer = await findCustomerForUser(req.user!, customerId);
    await assertNotCancelled(customer.id);
    const person = await prisma.user.findFirst({
      where: { id: newUserId, role: assignment.role as any, isActive: true, OR: [{ dealerId: customer.dealerId }, { dealerId: null }] },
    });
    if (!person) throw new HttpError(400, 'INVALID_ASSIGNEE', `Choose an active ${assignment.label.toLowerCase()} team member for this customer`);

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.customer.update({ where: { id: customerId }, data: { [roleType]: person.id } });
      if (roleType === 'assignedDocumentation') {
        await ensureChecklist(tx, customerId, person.id);
        await tx.documentationChecklist.update({ where: { customerId }, data: { assignedTo: person.id } });
      }
      if (roleType === 'assignedInstallation') {
        // A survey that is already booked goes to the new installer too
        await tx.visit.updateMany({
          where: { customerId, visitType: 'SITE_SURVEY', status: 'SCHEDULED' },
          data: { assignedTo: person.id },
        });
      }
      await tx.timelineEvent.create({
        data: {
          customerId,
          eventType: 'ASSIGNMENT_CHANGED',
          description: `${assignment.label} assigned to ${person.name}`,
          performedBy: req.user!.id,
        },
      });
      await tx.notification.create({
        data: {
          userId: person.id,
          type: 'TASK_ASSIGNED',
          title: 'Customer Assigned',
          message: `You have been assigned to customer ${customer.name} (${customer.customerCode})`,
          entityType: 'CUSTOMER',
          entityId: customerId,
        },
      });
      return result;
    });

    const { aadhaarNumber: _aadhaar, ...data } = updated;
    res.json({ success: true, data });
  } catch (err) { next(err); }
};

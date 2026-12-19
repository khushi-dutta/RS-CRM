import { NextFunction, Response } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { checklistPercent, ensureChecklist, updateChecklist as saveChecklist } from '../services/fulfilment.service';
import { cancelledCustomerIds, customerScope, findCustomerForUser } from '../utils/access';

export const getMyCustomers = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const customers = await prisma.customer.findMany({
      // Admins and project heads see every customer that has a documentation officer
      where: { assignedDocumentation: { not: null }, ...customerScope(req.user!), id: { notIn: await cancelledCustomerIds() } },
      select: {
        id: true, name: true, customerCode: true, phone: true, status: true, createdAt: true,
        docChecklist: true,
        documentationUser: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({
      success: true,
      data: customers.map((c) => ({ ...c, completionPercentage: checklistPercent(c.docChecklist) })),
    });
  } catch (err) { next(err); }
};

export const getChecklist = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const customer = await findCustomerForUser(req.user!, req.params.customerId);
    const checklist = await prisma.$transaction((tx) =>
      ensureChecklist(tx, customer.id, customer.assignedDocumentation || req.user!.id));
    res.json({ success: true, data: checklist });
  } catch (err) { next(err); }
};

export const updateChecklist = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await saveChecklist(req.user!, req.params.customerId, req.body) });
  } catch (err) { next(err); }
};

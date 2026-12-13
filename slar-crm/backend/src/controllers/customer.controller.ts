import { NextFunction, Response } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';
import { stageOf } from '../services/fulfilment.service';
import { HttpError, customerPermissions, customerScope, documentScope } from '../utils/access';

export const listCustomers = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const customers = await prisma.customer.findMany({
      where: customerScope(req.user!),
      include: {
        salesperson: { select: { name: true } },
        documentationUser: { select: { name: true } },
        installationUser: { select: { name: true } },
        accountantUser: { select: { name: true } },
        zone: { select: { name: true } },
        docChecklist: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: customers });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
};

/** Everything the customer page shows. Money and documents are left out for roles that may not see them. */
export const getCustomerById = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const can = customerPermissions(user.role);
    const contact = { select: { id: true, name: true, phone: true } };

    const found = await prisma.customer.findFirst({
      where: { id: req.params.id, ...customerScope(user) },
      include: {
        salesperson: contact,
        documentationUser: contact,
        installationUser: contact,
        accountantUser: contact,
        zone: { select: { id: true, name: true, city: true } },
        docChecklist: true,
        bomItems: { orderBy: { itemName: 'asc' } },
        siteSurveys: { select: { id: true, bomGenerated: true, completedAt: true } },
        visits: {
          select: { id: true, visitType: true, status: true, scheduledAt: true },
          orderBy: { scheduledAt: 'asc' },
        },
        proposals: {
          where: { status: 'ACCEPTED' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { systemSizeKw: true, panelBrand: true, panelModel: true, panelCount: true, inverterBrand: true, inverterModel: true },
        },
      },
    });
    if (!found) throw new HttpError(404, 'NOT_FOUND', 'Customer not found');

    const { aadhaarNumber, proposals, ...customer } = found;
    const lead = customer.leadId
      ? await prisma.lead.findUnique({ where: { id: customer.leadId }, select: { id: true, rawLeadId: true } })
      : null;

    const [invoices, payments, documents, events, calls] = await Promise.all([
      can.viewFinance
        ? prisma.invoice.findMany({
            where: { customerId: customer.id },
            orderBy: { createdAt: 'asc' },
            select: { id: true, invoiceNumber: true, status: true, paidAmount: true, dueAmount: true, dueDate: true, createdAt: true },
          })
        : [],
      can.viewFinance
        ? prisma.payment.findMany({
            where: { customerId: customer.id },
            orderBy: { paymentDate: 'desc' },
            include: { recorder: { select: { name: true } } },
          })
        : [],
      can.documents
        ? prisma.document.findMany({
            where: { customerId: customer.id, ...documentScope(user) },
            orderBy: { createdAt: 'desc' },
            select: { id: true, type: true, createdAt: true, uploader: { select: { name: true } } },
          })
        : [],
      prisma.timelineEvent.findMany({
        where: {
          OR: [{ customerId: customer.id }, ...(lead ? [{ leadId: lead.id }] : [])],
          // Amounts are written into the event text
          ...(can.viewFinance ? {} : { NOT: { description: { contains: '₹' } } }),
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { performer: { select: { name: true } } },
      }),
      prisma.callLog.findMany({
        where: { entityId: { in: [customer.id, ...(lead ? [lead.id, lead.rawLeadId] : [])] } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { caller: { select: { name: true } } },
      }),
    ]);

    const activity = [
      ...events.map((e) => ({
        id: e.id, kind: 'EVENT', title: e.eventType, description: e.description, by: e.performer?.name ?? null, at: e.createdAt,
      })),
      ...calls.map((c) => ({
        id: c.id, kind: 'CALL', title: c.disposition, description: c.notes, by: c.caller?.name ?? null, at: c.createdAt,
      })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 50);

    res.json({
      success: true,
      data: { ...customer, stage: stageOf(customer), proposal: proposals[0] ?? null, invoices, payments, documents, activity, can },
    });
  } catch (err) { next(err); }
};

export const assignDocumentation = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const customerId = req.params.id;
    const { documentationOfficerId } = req.body;

    // Must be Admin or Project Head
    if (!req.user || (req.user.role !== UserRole.ADMIN && req.user.role !== UserRole.PROJECT_HEAD)) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }

    const customer = await prisma.customer.findUnique({
      where: { id: customerId }
    });

    if (!customer) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }

    // Assign officer
    const updatedCustomer = await prisma.customer.update({
      where: { id: customerId },
      data: { assignedDocumentation: documentationOfficerId }
    });

    // Also update checklist assignedTo if exists
    await prisma.documentationChecklist.updateMany({
      where: { customerId: customerId },
      data: { assignedTo: documentationOfficerId }
    });
    
    // Log timeline event
    await prisma.timelineEvent.create({
      data: {
        customerId,
        eventType: 'ASSIGNMENT_CHANGED',
        description: `Documentation officer manually reassigned.`,
        performedBy: req.user.id
      }
    });

    res.json({ success: true, data: updatedCustomer });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
};

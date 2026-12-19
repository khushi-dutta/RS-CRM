import { NextFunction, Response } from 'express';
import { prisma } from '../lib/clients';
import { sendServerError } from '../utils/server-error';
import { AuthenticatedRequest } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';
import { stageOf, cancelCustomer as runCancelCustomer } from '../services/fulfilment.service';
import {
  HttpError, assertNotCancelled, cancelledCustomerIds, customerPermissions, customerScope, documentScope, findCustomerForUser,
  parsePageParams, requireCustomerPermission,
} from '../utils/access';
import { getAddressCoordinates } from '../utils/geo';
import { canViewAadhaar, maskAadhaar } from '../utils/aadhaar';

export const listCustomers = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const showMaskedAadhaar = canViewAadhaar(req.user!.role);
    const { page, limit, skip } = parsePageParams(req.query, 100, 1000);
    const where = customerScope(req.user!);
    const [customers, total, cancelled] = await Promise.all([
      prisma.customer.findMany({
        where,
        include: {
          salesperson: { select: { name: true } },
          documentationUser: { select: { name: true } },
          installationUser: { select: { name: true } },
          accountantUser: { select: { name: true } },
          zone: { select: { name: true } },
          docChecklist: true,
        },
        // The id settles equal dates, so that no row is skipped or repeated between two pages
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take: limit,
      }),
      prisma.customer.count({ where }),
      cancelledCustomerIds(),
    ]);
    const cancelledIds = new Set(cancelled);

    const sanitized = customers.map(({ aadhaarNumber, ...c }) => ({
      ...c,
      isCancelled: cancelledIds.has(c.id),
      ...(showMaskedAadhaar && aadhaarNumber ? { aadhaarMasked: maskAadhaar(aadhaarNumber) } : {}),
    }));

    res.json({ success: true, data: sanitized, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error: any) {
    sendServerError(res, error);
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
          select: {
            id: true, visitType: true, status: true, scheduledAt: true, notes: true, assignedTo: true,
            assignee: { select: { name: true } },
          },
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

    const cancellationSetting = await prisma.systemSetting.findUnique({ where: { key: `CANCELLED_CUSTOMER_${customer.id}` } });
    let cancellationInfo: any = null;
    if (cancellationSetting?.value) {
      try { cancellationInfo = JSON.parse(cancellationSetting.value); } catch { cancellationInfo = { cancelledAt: true }; }
    }

    res.json({
      success: true,
      data: {
        ...customer,
        ...(canViewAadhaar(user.role) && aadhaarNumber ? { aadhaarMasked: maskAadhaar(aadhaarNumber) } : {}),
        isCancelled: Boolean(cancellationInfo),
        cancellationInfo,
        stage: stageOf(customer),
        proposal: proposals[0] ?? null,
        invoices,
        payments,
        documents,
        activity,
        can,
      },
    });
  } catch (err) { next(err); }
};

const CONTACT_FIELDS: [string, string, number, boolean][] = [
  // field, label, longest, required
  ['name', 'Name', 100, true],
  ['phone', 'Phone', 20, true],
  ['altPhone', 'Other phone', 20, false],
  ['email', 'Email', 150, false],
  ['address', 'Address', 500, true],
  ['city', 'City', 100, true],
  ['pincode', 'Pincode', 6, true],
];

/** Corrects the contact details. The visits still to come move to the new address too. */
export const updateCustomer = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    requireCustomerPermission(user, 'edit');
    const customer = await findCustomerForUser(user, req.params.id);
    await assertNotCancelled(customer.id);

    const data: Record<string, any> = {};
    const changed: string[] = [];
    for (const [field, label, max, required] of CONTACT_FIELDS) {
      if (req.body[field] === undefined) continue;
      const isPhone = field === 'phone' || field === 'altPhone';
      const value = String(req.body[field] ?? '').trim().replace(isPhone ? /[\s\-()]/g : /$^/, '') || null;
      // What was saved before these checks stays as it is until somebody changes it
      if (value === ((customer as any)[field] || null)) continue;
      if (!value && required) throw new HttpError(400, 'VALIDATION_ERROR', `${label} is required`);
      if (value && value.length > max) throw new HttpError(400, 'VALIDATION_ERROR', `${label} can have up to ${max} characters`);
      if (value && isPhone && !/^(\+?91)?0?\d{10}$/.test(value)) throw new HttpError(400, 'VALIDATION_ERROR', `${label} must be a 10-digit number`);
      if (value && field === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new HttpError(400, 'VALIDATION_ERROR', 'Enter a valid email address');
      if (value && field === 'pincode' && !/^\d{6}$/.test(value)) throw new HttpError(400, 'VALIDATION_ERROR', 'The pincode has 6 digits');
      data[field] = value;
      changed.push(label.toLowerCase());
    }
    if (!changed.length) return res.json({ success: true, data: { id: customer.id } });

    const moved = ['address', 'city', 'pincode'].some((field) => field in data);
    if (moved) {
      const place = { ...customer, ...data };
      const found = await getAddressCoordinates([place.address, place.city, place.pincode].filter(Boolean).join(', ')).catch(() => null);
      // Without a new position the old one must go: it belongs to the old address
      data.lat = found?.lat ?? null;
      data.lng = found?.lng ?? null;
    }

    await prisma.$transaction(async (tx) => {
      await tx.customer.update({ where: { id: customer.id }, data });
      if (moved) {
        await tx.visit.updateMany({
          where: { customerId: customer.id, status: 'SCHEDULED', address: customer.address },
          data: { address: data.address ?? customer.address, lat: data.lat, lng: data.lng },
        });
      }
      await tx.timelineEvent.create({
        data: {
          customerId: customer.id,
          eventType: 'DETAILS_UPDATED',
          description: `Changed: ${changed.join(', ')}`,
          performedBy: user.id,
        },
      });
    });
    res.json({ success: true, data: { id: customer.id } });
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
    sendServerError(res, error);
  }
};

export const handleCancelCustomer = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const result = await runCancelCustomer(req.user!, req.params.id, req.body);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

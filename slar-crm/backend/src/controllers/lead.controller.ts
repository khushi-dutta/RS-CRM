import { Parser } from "json2csv";
import { parseSpreadsheetBuffer } from "../utils/spreadsheet";

import { Request, Response, NextFunction } from 'express';
import { NotificationType } from '@slar-crm/shared';
import { prisma } from '../lib/clients';
import { sendNotification } from '../services/notification.service';
import { notifyLeadAssigned } from '../services/lead-notification.service';
import { cancelBookedLeadVisits, notifyCancelledVisits } from '../services/visit.service';
import { HttpError, assertNotCustomer, findLeadForUser, findSalesperson, leadScope, parseBookingDay, parsePageParams } from '../utils/access';
import { followUpEvent, joinAddress, splitAddress } from '../utils/lead';

const toCoordinate = (value: any, label: string) => {
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new HttpError(400, 'VALIDATION_ERROR', `${label} must be a number`);
  return n;
};

// WON is missing on purpose: a lead is won only by closing the deal, which creates the customer.
const MANUAL_STATUSES = ['NEW', 'FOLLOW_UP', 'VISIT_SCHEDULED', 'PROPOSAL_SENT', 'NEGOTIATION', 'LOST'];

const canReassign = (user: any) => ['ADMIN', 'PROJECT_HEAD', 'CALLING_STAFF', 'DEALER_ADMIN'].includes(user.role);

const ALLOWED_LEAD_TRANSITIONS: Record<string, string[]> = {
  NEW: ['FOLLOW_UP', 'VISIT_SCHEDULED', 'LOST'],
  FOLLOW_UP: ['VISIT_SCHEDULED', 'PROPOSAL_SENT', 'LOST'],
  VISIT_SCHEDULED: ['FOLLOW_UP', 'PROPOSAL_SENT', 'LOST'],
  PROPOSAL_SENT: ['FOLLOW_UP', 'NEGOTIATION', 'LOST'],
  NEGOTIATION: ['FOLLOW_UP', 'PROPOSAL_SENT', 'LOST'],
  LOST: ['NEW', 'FOLLOW_UP'],
  WON: [],
};

/**
 * The stages a lead may be moved to by hand. "Visit scheduled" needs a visit that is still to come and
 * "Proposal sent" a proposal the customer has, so that neither can be claimed when it did not happen.
 */
async function nextStatuses(lead: { id: string; status: string }): Promise<string[]> {
  const allowed = ALLOWED_LEAD_TRANSITIONS[lead.status] ?? [];
  const [openVisits, sentProposals] = await Promise.all([
    prisma.visit.count({ where: { leadId: lead.id, status: { in: ['SCHEDULED', 'CHECKED_IN'] } } }),
    prisma.solarProposal.count({ where: { leadId: lead.id, status: { in: ['SENT', 'ACCEPTED'] } } }),
  ]);
  return allowed.filter((s) => (s !== 'VISIT_SCHEDULED' || openVisits > 0) && (s !== 'PROPOSAL_SENT' || sentProposals > 0));
}

const normalizePhone = (raw: any): string => String(raw ?? '').replace(/[\s\-()]/g, '').trim();
const phoneVariantsFor = (raw: any): string[] => {
  const n = normalizePhone(raw);
  if (!n) return [];
  const digits = n.replace(/^\+?91/, '');
  return [...new Set([String(raw).trim(), n, digits, `+91${digits}`, `91${digits}`])];
};

/** A changed phone number has to be a real one that no other lead, raw lead or customer already uses. */
async function checkNewPhone(lead: { id: string; rawLeadId: string | null; dealerId: string | null }, raw: any) {
  const phone = normalizePhone(raw);
  if (!/^\+?\d{10,15}$/.test(phone)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'A valid phone number (at least 10 digits) is required');
  }
  const where = { phone: { in: phoneVariantsFor(phone) }, dealerId: lead.dealerId };
  const select = { id: true };
  const others = await Promise.all([
    prisma.lead.findFirst({ where: { ...where, id: { not: lead.id } }, select }),
    prisma.customer.findFirst({ where: { ...where, OR: [{ leadId: null }, { leadId: { not: lead.id } }] }, select }),
    prisma.rawLead.findFirst({ where: { ...where, ...(lead.rawLeadId ? { id: { not: lead.rawLeadId } } : {}) }, select }),
  ]);
  if (others.some(Boolean)) throw new HttpError(400, 'DUPLICATE', `Phone number ${phone} already exists in CRM`);
  return phone;
}

/** The leads this user may see that match the board's filters and search box. The list and the export share it. */
function leadFilters(user: any, query: Request['query']) {
  const { status, assignedSalesperson, zoneId, dateFrom, dateTo } = query;
  const where: any = leadScope(user);

  if (status) where.status = status;
  if (assignedSalesperson && user.role !== 'SALESPERSON') where.assignedSalesperson = assignedSalesperson;
  if (zoneId) where.zoneId = zoneId;
  if (dateFrom || dateTo) {
    where.createdAt = {};
    if (dateFrom) where.createdAt.gte = new Date(dateFrom as string);
    if (dateTo) where.createdAt.lte = new Date(dateTo as string);
  }

  const search = String(query.search ?? '').trim();
  if (search) {
    const text = { contains: search, mode: 'insensitive' };
    where.OR = [{ name: text }, { leadCode: text }, { phone: { contains: search } }];
    // Phones are saved without spaces, so "98765 43210" has to match too
    if (/^[\d\s\-()+]+$/.test(search) && normalizePhone(search)) where.OR.push({ phone: { contains: normalizePhone(search) } });
  }
  return where;
}

export const listLeads = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit, skip } = parsePageParams(req.query, 20);
    const where = leadFilters((req as any).user, req.query);

    const [leads, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        include: {
          salesperson: { select: { name: true } },
          zone: { select: { name: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      prisma.lead.count({ where }),
    ]);

    const data = leads.map((lead) => ({ ...lead, ...splitAddress(lead.address) }));
    res.json({ success: true, data: { leads: data, total, page, limit } });
  } catch (err) { next(err); }
};

export const getLead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const lead = await prisma.lead.findFirst({
      where: { id: req.params.id, ...leadScope((req as any).user) },
      include: {
        salesperson: { select: { name: true, phone: true } },
        zone: { select: { name: true } },
        customer: { select: { id: true, customerCode: true } },
        timelineEvents: { orderBy: { createdAt: 'desc' }, include: { performer: { select: { name: true } } } },
        visits: { orderBy: { scheduledAt: 'desc' } },
        proposals: { orderBy: { createdAt: 'desc' } }
      }
    });

    if (!lead) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Lead not found' } });
    
    // Fetch polymorphic call logs
    const callLogs = await prisma.callLog.findMany({
      where: { entityType: 'LEAD', entityId: lead.id },
      orderBy: { createdAt: 'desc' },
      include: { caller: { select: { name: true } } }
    });

    const latest = (eventType: string) => lead.timelineEvents.find((e) => e.eventType === eventType);
    const isOpen = lead.status !== 'WON' && lead.status !== 'LOST';
    const nextVisit = lead.visits.find((v) => v.status === 'SCHEDULED' || v.status === 'CHECKED_IN');

    res.json({
      success: true,
      data: {
        ...lead,
        ...splitAddress(lead.address),
        notes: latest('NOTE_ADDED')?.description ?? null,
        followUpDate: isOpen ? (latest('FOLLOW_UP_SCHEDULED')?.metadata as any)?.followUpAt ?? null : null,
        visitDate: nextVisit?.scheduledAt ?? null,
        nextStatuses: lead.customer ? [] : await nextStatuses(lead),
        canReassign: canReassign((req as any).user) && !lead.customer,
        callLogs,
      },
    });
  } catch (err) { next(err); }
};

export const updateLead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const { name, phone, email, address, city, pincode, lat, lng, mapLink, notes, followUpDate, lostReason, assignedSalesperson } = req.body;
    let { status } = req.body;
    const existing = await findLeadForUser(user, req.params.id);

    if (name !== undefined && !String(name ?? '').trim()) throw new HttpError(400, 'VALIDATION_ERROR', 'Name cannot be empty');
    if (phone !== undefined && !String(phone ?? '').trim()) throw new HttpError(400, 'VALIDATION_ERROR', 'Phone cannot be empty');

    // An old number that is only sent along with other changes stays as it is
    const newPhone = phone !== undefined && String(phone).trim() !== existing.phone ? await checkNewPhone(existing, phone) : null;

    let followUpAt: Date | null = null;
    if (followUpDate) {
      followUpAt = parseBookingDay(followUpDate, 'Follow-up date');
      // A follow-up must not pull a lead back from a later stage such as NEGOTIATION.
      if (!status && ['NEW', 'LOST'].includes(existing.status)) status = 'FOLLOW_UP';
    }

    const statusChanged = Boolean(status) && status !== existing.status;
    if (statusChanged) {
      if (status === 'WON') {
        throw new HttpError(409, 'USE_CLOSE_DEAL', 'A lead is won by closing the deal on one of its proposals');
      }
      if (!MANUAL_STATUSES.includes(status)) throw new HttpError(400, 'VALIDATION_ERROR', `Unknown status ${status}`);
      const allowedNext = ALLOWED_LEAD_TRANSITIONS[existing.status] ?? [];
      if (!allowedNext.includes(status)) {
        throw new HttpError(400, 'INVALID_STATUS_TRANSITION', `Cannot change status directly from ${existing.status} to ${status}`);
      }
      // A new follow-up date moves a new or lost lead along by itself, which nextStatuses always allows
      if (!(await nextStatuses(existing)).includes(status)) {
        throw new HttpError(409, 'NOT_YET', status === 'PROPOSAL_SENT'
          ? 'Send a proposal from this lead first. The stage then changes by itself.'
          : 'Schedule a visit for this lead first. The stage then changes by itself.');
      }
      if (status === 'LOST' && !lostReason?.trim()) {
        throw new HttpError(400, 'LOST_REASON_REQUIRED', 'Please give the reason this lead was lost');
      }
    }
    if (statusChanged || followUpAt) await assertNotCustomer(existing.id);

    const newOwner = assignedSalesperson && assignedSalesperson !== existing.assignedSalesperson ? String(assignedSalesperson) : null;
    if (newOwner && !canReassign(user)) throw new HttpError(403, 'FORBIDDEN', 'Your role cannot give this lead to another salesperson');
    if (newOwner) await assertNotCustomer(existing.id);
    const owner = newOwner ? await findSalesperson(newOwner, existing.dealerId) : null;

    const data: any = {};
    if (owner) data.assignedSalesperson = owner.id;
    if (name !== undefined) data.name = String(name).trim();
    if (newPhone) data.phone = newPhone;
    if (email !== undefined) data.email = email || null;
    if (city !== undefined) data.city = city || null;
    if (pincode !== undefined) data.pincode = pincode || null;
    if (lat !== undefined) data.lat = toCoordinate(lat, 'Latitude');
    if (lng !== undefined) data.lng = toCoordinate(lng, 'Longitude');
    if (address !== undefined || mapLink !== undefined) {
      const current = splitAddress(existing.address);
      data.address = joinAddress(
        address !== undefined ? address : current.address,
        mapLink !== undefined ? mapLink : current.mapLink,
      );
    }
    if (statusChanged) {
      data.status = status;
      data.lostReason = status === 'LOST' ? lostReason.trim() : null;
    }

    const events: any[] = [];
    if (statusChanged) {
      events.push({
        eventType: 'STATUS_UPDATE',
        description: `Status changed from ${existing.status} to ${status}${data.lostReason ? `: ${data.lostReason}` : ''}`,
      });
    }
    if (owner) events.push({ eventType: 'ASSIGNMENT_CHANGED', description: `Lead given to ${owner.name}` });
    if (followUpAt) events.push(followUpEvent(followUpAt));
    if (notes?.trim()) events.push({ eventType: 'NOTE_ADDED', description: notes.trim() });

    let cancelled: Awaited<ReturnType<typeof cancelBookedLeadVisits>> = [];
    const updated = await prisma.$transaction(async (tx) => {
      for (const event of events) {
        await tx.timelineEvent.create({ data: { ...event, leadId: existing.id, performedBy: user.id } });
      }
      // The visits still to come go to the new salesperson too
      if (owner) {
        await tx.visit.updateMany({
          where: { leadId: existing.id, status: 'SCHEDULED', assignedTo: existing.assignedSalesperson },
          data: { assignedTo: owner.id },
        });
      }
      if (data.status === 'LOST') cancelled = await cancelBookedLeadVisits(tx, existing.id, user.id, 'the lead was lost');
      return tx.lead.update({ where: { id: existing.id }, data });
    });
    await notifyCancelledVisits(cancelled, user.id, updated.name, 'the lead was lost');

    if (owner && owner.id !== user.id) {
      await sendNotification({
        userId: owner.id,
        type: NotificationType.NEW_LEAD_ASSIGNED,
        title: 'Lead given to you',
        message: `${updated.name} (${updated.leadCode}) is now yours`,
        entityType: 'LEAD',
        entityId: updated.id,
        channels: ['IN_APP'],
      });
    }

    res.json({ success: true, data: { ...updated, ...splitAddress(updated.address) } });
  } catch (err) { next(err); }
};

export const addCallLog = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { callType, disposition, notes, followUpAt, duration } = req.body;
    await findLeadForUser((req as any).user, req.params.id);
    const log = await prisma.callLog.create({
      data: {
        entityType: 'LEAD',
        entityId: req.params.id,
        calledBy: (req as any).user.id,
        callType,
        disposition,
        notes,
        followUpAt: followUpAt ? new Date(followUpAt) : null,
        duration: duration ? parseInt(duration) : null,
      },
    });

    res.status(201).json({ success: true, data: log });
  } catch (err) { next(err); }
};

/** The active salesperson with the fewest open leads, so that new leads are shared out. */
async function leastBusySalesperson(dealerId: string | null) {
  const team = await prisma.user.findMany({
    where: { role: 'SALESPERSON', isActive: true, dealerId },
    orderBy: { createdAt: 'asc' },
  });
  if (team.length < 2) return team[0] ?? null;
  const counts = await prisma.lead.groupBy({
    by: ['assignedSalesperson'],
    where: { assignedSalesperson: { in: team.map((u) => u.id) }, status: { notIn: ['WON', 'LOST'] } },
    _count: { _all: true },
  });
  const open = new Map(counts.map((c) => [c.assignedSalesperson, c._count._all]));
  return team.reduce((best, u) => ((open.get(u.id) ?? 0) < (open.get(best.id) ?? 0) ? u : best));
}

/** Picks the salesperson and zone for a lead that is created directly, without a raw lead. */
async function resolveAssignment(user: any, requested: { assignedSalesperson?: string; zoneId?: string }) {
  const dealerId = user.dealerId ?? null;
  const requestedId = user.role === 'SALESPERSON' ? user.id : requested.assignedSalesperson;
  const salesperson = requestedId
    ? await findSalesperson(String(requestedId), dealerId)
    : await leastBusySalesperson(dealerId);
  if (!salesperson) {
    throw new HttpError(400, 'NO_SALESPERSON', 'Add an active salesperson before creating leads');
  }

  const zoneId = requested.zoneId || salesperson.zoneId;
  const zone = zoneId
    ? await prisma.zone.findUnique({ where: { id: String(zoneId) } })
    : await prisma.zone.findFirst({ orderBy: { name: 'asc' } });
  if (!zone) throw new HttpError(400, 'NO_ZONE', 'Choose a valid zone, or ask an admin to create one');

  return { salespersonId: salesperson.id, zoneId: zone.id };
}

/** Creates a lead and its raw lead together, so the raw lead can no longer be converted a second time. */
async function createDirectLead(user: any, input: any, leadCode: string, source: 'MANUAL' | 'EXCEL_UPLOAD') {
  const dealerId = user.dealerId ?? null;
  const phone = normalizePhone(input.phone);
  if (!phone || phone.replace(/\D/g, '').length < 10) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'A valid phone number (at least 10 digits) is required');
  }
  const variants = phoneVariantsFor(phone);

  const [dupLead, dupCustomer, dupRaw] = await Promise.all([
    prisma.lead.findFirst({ where: { phone: { in: variants }, dealerId }, select: { id: true } }),
    prisma.customer.findFirst({ where: { phone: { in: variants }, dealerId }, select: { id: true } }),
    prisma.rawLead.findFirst({ where: { phone: { in: variants }, dealerId }, select: { id: true, status: true } }),
  ]);
  if (dupLead || dupCustomer || dupRaw) {
    throw new HttpError(400, 'DUPLICATE', `Phone number ${phone} already exists in CRM`);
  }

  const { salespersonId, zoneId } = await resolveAssignment(user, input);
  const contact = {
    name: String(input.name).trim(),
    phone,
    email: input.email || null,
    city: input.city || null,
    pincode: input.pincode ? String(input.pincode) : null,
  };
  const lat = toCoordinate(input.lat ?? null, 'Latitude');
  const lng = toCoordinate(input.lng ?? null, 'Longitude');

  return prisma.$transaction(async (tx) => {
    const rawLead = await tx.rawLead.create({
      data: { ...contact, address: input.address || null, source, status: 'CONVERTED', dealerId },
    });

    const lead = await tx.lead.create({
      data: {
        ...contact,
        leadCode,
        rawLeadId: rawLead.id,
        address: joinAddress(input.address, input.googleMapsLink),
        lat,
        lng,
        zoneId,
        assignedSalesperson: salespersonId,
        dealerId,
      },
      include: { salesperson: { select: { name: true } }, zone: { select: { name: true } } },
    });

    const events = [{ eventType: 'LEAD_CREATED', description: 'Lead created' }];
    if (input.notes) events.push({ eventType: 'NOTE_ADDED', description: String(input.notes) });
    await tx.timelineEvent.createMany({
      data: events.map((e) => ({ ...e, leadId: lead.id, performedBy: user.id })),
    });
    return lead;
  });
}

export const createLead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, phone } = req.body;
    if (!name || !phone) throw new HttpError(400, 'VALIDATION_ERROR', 'name and phone are required');
    const lead = await createDirectLead((req as any).user, req.body, `LD-${Date.now()}`, 'MANUAL');
    await notifyLeadAssigned(lead.assignedSalesperson, (req as any).user.id, [lead]);
    res.status(201).json({ success: true, data: { ...lead, ...splitAddress(lead.address) } });
  } catch (err) { next(err); }
};

export const bulkUploadLeads = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.file) throw new HttpError(400, 'NO_FILE', 'No file uploaded');
    const { rows } = await parseSpreadsheetBuffer(req.file.buffer, req.file.originalname);
    if (rows.length === 0) throw new HttpError(400, 'EMPTY', 'Empty file');

    let inserted = 0;
    const added = new Map<string, Awaited<ReturnType<typeof createDirectLead>>[]>();
    const errors: { row: number; reason: string }[] = [];
    const batch = Date.now();
    for (let idx = 0; idx < rows.length; idx++) {
      const record = rows[idx];
      if (!record.name || !record.phone) {
        errors.push({ row: idx + 2, reason: "Missing required: name, phone" }); continue;
      }
      try {
        const lead = await createDirectLead((req as any).user, record, `LD-${batch}-${idx}`, 'EXCEL_UPLOAD');
        inserted++;
        added.set(lead.assignedSalesperson, [...(added.get(lead.assignedSalesperson) ?? []), lead]);
      } catch (err) {
        errors.push({ row: idx + 2, reason: err instanceof HttpError ? err.message : "Failed to save record" });
      }
    }
    for (const [salespersonId, leads] of added) await notifyLeadAssigned(salespersonId, (req as any).user.id, leads);
    res.json({ success: true, data: { inserted, errors } });
  } catch (err) { next(err); }
};

export const exportLeads = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const where = leadFilters((req as any).user, req.query);
    const leads = await prisma.lead.findMany({ where, include: { salesperson: { select: { name: true } }, zone: { select: { name: true } } }, orderBy: { createdAt: "desc" } });
    if (leads.length === 0) return res.status(400).json({ success: false, error: { code: "NO_DATA", message: "No leads found" } });

    const data = leads.map((lead: any) => ({
      "Lead Code": lead.leadCode, "Name": lead.name, "Phone": lead.phone, "Status": lead.status,
      "Zone": lead.zone?.name || "", "Assigned Salesperson": lead.salesperson?.name || "", "Created At": new Date(lead.createdAt).toISOString().split("T")[0]
    }));
    
    const csv = new Parser().parse(data);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=leads.csv");
    res.send(csv);
  } catch (err) { next(err); }
};

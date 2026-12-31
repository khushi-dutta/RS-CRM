import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { haversineDistance, getAddressCoordinates } from '../utils/geo';
import { optimizeRoute } from '../services/route.service';
import { cancelBookedLeadVisits, notifyCancelledVisits, notifyVisitor, visitTime } from '../services/visit.service';
import { getOfficeLocation } from '../services/settings.service';
import { uploadBufferToS3, uploadBase64ToS3 } from '../utils/s3';
import { indiaDate, indiaDayRange, startOfIndiaDay } from '../utils/india-time';
import { HttpError, assertNotCancelled, assertNotCustomer, findLeadForUser, findSalesperson, findVisitForUser, parseBookingDay, parseBookingTime, parsePageParams, visitScope } from '../utils/access';
import { followUpEvent, splitAddress } from '../utils/lead';

const ONE_HOUR = 60 * 60 * 1000;

/** Midnight on the 1st of this month in India, whatever time zone the server runs in. */
const INDIA_OFFSET = 5.5 * ONE_HOUR;
const startOfMonthInIndia = (now: Date) => {
  const india = new Date(now.getTime() + INDIA_OFFSET);
  return new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), 1) - INDIA_OFFSET);
};

const assertActiveVisit = (visit: { status: string }) => {
  if (visit.status !== 'SCHEDULED' && visit.status !== 'CHECKED_IN') {
    throw new HttpError(409, 'INVALID_STATUS', `This visit is already ${visit.status.toLowerCase().replace('_', ' ')}`);
  }
};

// SiteSurvey needs a customer, so what is noted during a lead visit is kept on the lead's timeline.
const LEAD_SURVEY = 'VISIT_SURVEY_SAVED';
const findLeadSurvey = (visitId: string) =>
  prisma.timelineEvent.findFirst({
    where: { eventType: LEAD_SURVEY, metadata: { path: ['visitId'], equals: visitId } },
  });

// What a sales visit can end with, and the stage it moves the lead to
const OUTCOMES: Record<string, { status: 'NEGOTIATION' | 'FOLLOW_UP' | 'LOST'; text: string }> = {
  AGREED: { status: 'NEGOTIATION', text: 'customer agreed to go ahead' },
  FOLLOW_UP: { status: 'FOLLOW_UP', text: 'follow-up needed' },
  NOT_INTERESTED: { status: 'LOST', text: 'not interested' },
};

export const listVisits = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { type, status, assignedTo, date, customerId, leadId } = req.query;
    const user = (req as any).user;
    const where: any = visitScope(user);

    if (type) where.visitType = type;
    if (status) where.status = status;
    // Someone who sees only their own visits cannot ask for another person's
    if (assignedTo && !where.assignedTo) where.assignedTo = assignedTo;
    if (customerId) where.customerId = customerId;
    if (leadId) where.leadId = leadId;
    
    if (date) {
      // The India day asked for
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? String(date) : indiaDate(new Date(date as string));
      const { start, end } = indiaDayRange(day);
      where.scheduledAt = { gte: start, lte: end };
    }

    const { page, limit, skip } = parsePageParams(req.query, 100);
    const [visits, total] = await Promise.all([
      prisma.visit.findMany({
        where,
        include: {
          lead: { select: { name: true, phone: true } },
          customer: { select: { name: true, phone: true } },
          assignee: { select: { name: true } }
        },
        orderBy: { scheduledAt: 'asc' },
        skip,
        take: limit,
      }),
      prisma.visit.count({ where }),
    ]);

    res.json({ success: true, data: visits, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err) { next(err); }
};

export const scheduleVisit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { leadId, customerId, visitType, notes, assignedTo } = req.body;
    const user = (req as any).user;

    if (!leadId === !customerId) {
      throw new HttpError(400, 'BAD_REQUEST', 'A visit belongs to one lead or one customer');
    }
    if (!['SALES_VISIT', 'SITE_SURVEY'].includes(visitType)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'visitType must be SALES_VISIT or SITE_SURVEY');
    }
    const startsAt = parseBookingTime(req.body.scheduledAt, 'Visit time');

    const lead = leadId ? await findLeadForUser(user, leadId) : null;
    if (lead) await assertNotCustomer(lead.id);
    const customer = customerId
      ? await prisma.customer.findFirst({
          where: {
            id: customerId,
            ...(user.dealerId ? { dealerId: user.dealerId } : {}),
            ...(user.role === 'SALESPERSON' ? { assignedSalesperson: user.id } : {}),
          },
        })
      : null;
    const target = lead || customer;
    if (!target) throw new HttpError(404, 'NOT_FOUND', 'Customer not found');
    if (customer) await assertNotCancelled(customer.id);

    // A customer's site survey goes to their installer. Apart from that a salesperson books their own visits,
    // and others book for the person they name, else for the assigned salesperson.
    let assigneeId: string;
    if (customer?.assignedInstallation && visitType === 'SITE_SURVEY' && !(assignedTo && user.role !== 'SALESPERSON')) {
      assigneeId = customer.assignedInstallation;
    } else if (user.role === 'SALESPERSON') {
      assigneeId = user.id;
    } else if (assignedTo && visitType === 'SITE_SURVEY') {
      const assignee = await prisma.user.findFirst({
        where: { id: assignedTo, isActive: true, OR: [{ dealerId: target.dealerId }, { dealerId: null }] },
      });
      if (!assignee) throw new HttpError(400, 'INVALID_ASSIGNEE', 'Choose an active person from the same dealer');
      assigneeId = assignee.id;
    } else {
      assigneeId = (await findSalesperson(assignedTo || target.assignedSalesperson, target.dealerId)).id;
    }

    const ownAddress = splitAddress(target.address).address || [target.city, target.pincode].filter(Boolean).join(' ');
    const address = req.body.address?.trim() || ownAddress;
    if (!address) throw new HttpError(400, 'ADDRESS_REQUIRED', 'Add an address for this visit');
    const atOwnAddress = address === ownAddress;

    let lat = atOwnAddress ? target.lat : null;
    let lng = atOwnAddress ? target.lng : null;
    if (lat == null || lng == null) {
      try {
        ({ lat, lng } = await getAddressCoordinates(address));
        if (atOwnAddress && lead) await prisma.lead.update({ where: { id: lead.id }, data: { lat, lng } });
        if (atOwnAddress && customer) await prisma.customer.update({ where: { id: customer.id }, data: { lat, lng } });
      } catch {
        // The visit is still useful without a map position
        lat = null;
        lng = null;
      }
    }

    const visit = await prisma.$transaction(async (tx) => {
      const created = await tx.visit.create({
        data: {
          leadId: lead?.id,
          customerId: customer?.id,
          visitType,
          scheduledAt: startsAt,
          scheduledEndAt: new Date(startsAt.getTime() + ONE_HOUR),
          address,
          lat,
          lng,
          assignedTo: assigneeId,
          scheduledBy: user.id,
          notes,
        },
      });
      // Only earlier stages move forward; a visit during negotiation does not restart the pipeline.
      if (lead && ['NEW', 'FOLLOW_UP', 'LOST'].includes(lead.status)) {
        await tx.lead.update({ where: { id: lead.id }, data: { status: 'VISIT_SCHEDULED', lostReason: null } });
      }
      await tx.timelineEvent.create({
        data: {
          leadId: lead?.id,
          customerId: customer?.id,
          eventType: 'VISIT_SCHEDULED',
          description: `${visitType === 'SALES_VISIT' ? 'Sales visit' : 'Site survey'} scheduled for ${visitTime(startsAt)}`,
          performedBy: user.id,
        },
      });
      return created;
    });

    await notifyVisitor(
      visit, user.id, 'New Visit Assigned',
      `${visitType === 'SALES_VISIT' ? 'Sales visit' : 'Site survey'} to ${target.name} on ${visitTime(startsAt)}`,
    );

    res.status(201).json({ success: true, data: visit });
  } catch(err) { next(err); }
};

export const getVisit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const visit = await prisma.visit.findFirst({
      where: { id: req.params.id, ...visitScope((req as any).user) },
      include: {
        lead: true,
        customer: true,
        assignee: { select: { id: true, name: true, phone: true } },
        siteSurveys: true // include form data
      }
    });
    if (!visit) throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
    if (visit.customer) {
      const { aadhaarNumber: _aadhaar, ...customer } = visit.customer;
      return res.json({ success: true, data: { ...visit, customer } });
    }
    res.json({ success: true, data: visit });
  } catch(err) { next(err); }
};

/** The name of the lead or customer a visit is to. */
const visitName = async ({ leadId, customerId }: { leadId: string | null; customerId: string | null }) => {
  const contact = customerId
    ? await prisma.customer.findUnique({ where: { id: customerId }, select: { name: true } })
    : await prisma.lead.findFirst({ where: { id: leadId! }, select: { name: true } });
  return contact?.name ?? 'the customer';
};

export const rescheduleVisit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const startsAt = parseBookingTime(req.body.scheduledAt, 'Visit time');
    const visit = await findVisitForUser(user, req.params.id);
    assertActiveVisit(visit);

    const updated = await prisma.visit.update({
      where: { id: visit.id },
      data: { scheduledAt: startsAt, scheduledEndAt: new Date(startsAt.getTime() + ONE_HOUR) }
    });
    if (visit.assignedTo !== user.id) {
      await notifyVisitor(visit, user.id, 'Visit moved', `The visit to ${await visitName(visit)} is now on ${visitTime(startsAt)}`);
    }

    res.json({ success: true, data: updated });
  } catch(err) { next(err); }
};

export const cancelVisit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const visit = await findVisitForUser(user, req.params.id);
    assertActiveVisit(visit);
    const { leadId, customerId } = visit;

    const updated = await prisma.$transaction(async (tx) => {
      const cancelled = await tx.visit.update({ where: { id: visit.id }, data: { status: 'CANCELLED' } });
      // Without another visit the lead is no longer "visit scheduled", and somebody has to call the customer again
      if (leadId && !(await tx.visit.count({ where: { leadId, status: { in: ['SCHEDULED', 'CHECKED_IN'] } } }))) {
        await tx.lead.updateMany({ where: { id: leadId, status: 'VISIT_SCHEDULED' }, data: { status: 'FOLLOW_UP' } });
      }
      await tx.timelineEvent.create({
        data: { leadId, customerId, eventType: 'VISIT_CANCELLED', description: 'Visit cancelled', performedBy: user.id },
      });
      return cancelled;
    });
    if (visit.assignedTo !== user.id) {
      await notifyVisitor(visit, user.id, 'Visit cancelled', `The visit to ${await visitName(visit)} on ${visitTime(visit.scheduledAt)} was cancelled`);
    }
    res.json({ success: true, data: updated });
  } catch(err) { next(err); }
};

export const getMyRoute = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    // A salesperson sees their own route; an admin sees the open visits they are allowed to see,
    // or one salesperson's when the screen asks for them
    const who = user.role === 'SALESPERSON'
      ? { assignedTo: user.id }
      : { ...visitScope(user), ...(req.query.assignedTo ? { assignedTo: String(req.query.assignedTo) } : {}) };

    const visits = await prisma.visit.findMany({
      where: { ...who, status: { notIn: ['CANCELLED', 'COMPLETED'] } },
      include: {
        lead: { select: { name: true, address: true, phone: true, email: true, customerId: true } },
        customer: { select: { name: true, address: true, phone: true, email: true } },
      }
    });

    const route = optimizeRoute(visits);
    // The route starts at the office, when its place is saved in the settings
    res.json({ success: true, data: route, office: await getOfficeLocation(user.dealerId ?? null) });
  } catch(err) { next(err); }
};

export const getCalendar = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { start, end } = req.query;
    const user = (req as any).user;
    const where: any = visitScope(user);

    if (start && end) {
      where.scheduledAt = { gte: new Date(start as string), lte: new Date(end as string) };
    }

    const visits = await prisma.visit.findMany({
      where,
      include: { lead: { select: { name: true } }, customer: { select: { name: true } } }
    });

    const parsedEvents = visits.map(v => ({
      id: v.id,
      title: `${v.visitType} - ${v.lead?.name || v.customer?.name}`,
      start: v.scheduledAt,
      end: v.scheduledEndAt,
      backgroundColor: v.status === 'COMPLETED' ? '#10b981' : v.status === 'CANCELLED' ? '#ef4444' : '#3b82f6'
    }));

    res.json({ success: true, data: parsedEvents });
  } catch(err) { next(err); }
};

export const getVisitForm = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const visit = await findVisitForUser((req as any).user, req.params.id);
    const survey = visit.customerId
      ? await prisma.siteSurvey.findFirst({ where: { visitId: visit.id } })
      : ((await findLeadSurvey(visit.id))?.metadata as any)?.survey;
    res.json({ success: true, data: survey || {} });
  } catch(err) { next(err); }
};

export const updateVisitForm = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const visitId = req.params.id;
    const data = req.body;
    // Map form properties to SiteSurvey table (simplified match against Schema model 16)
    
    const user = (req as any).user;
    const visit = await findVisitForUser(user, visitId);
    assertActiveVisit(visit);

    if (!visit.customerId) {
      const survey = {
        roofDimensions: data.systemSizeKw ? { size: data.systemSizeKw } : {},
        roofType: data.roofType ?? null,
        panelCount: data.panelCount ?? null,
        inverterModel: data.inverterBrand ?? null,
        specialNotes: data.notes ?? null,
      };
      const event = {
        leadId: visit.leadId,
        eventType: LEAD_SURVEY,
        description: `Site details noted during the sales visit${data.notes ? `: ${data.notes}` : ''}`,
        performedBy: user.id,
        metadata: { visitId, survey } as any,
      };
      const saved = await findLeadSurvey(visitId);
      if (saved) await prisma.timelineEvent.update({ where: { id: saved.id }, data: event });
      else await prisma.timelineEvent.create({ data: event });
      return res.json({ success: true, data: survey });
    }

    const existing = await prisma.siteSurvey.findFirst({ where: { visitId } });
    
    let survey;
    if (existing) {
      survey = await prisma.siteSurvey.update({
        where: { id: existing.id },
        data: {
          roofDimensions: (data.systemSizeKw ? { size: data.systemSizeKw } : existing.roofDimensions) as any,
          roofType: data.roofType || existing.roofType,
          panelCount: data.panelCount || existing.panelCount,
          inverterCount: 1,
          inverterModel: data.inverterBrand || existing.inverterModel,
          specialNotes: data.notes || existing.specialNotes
        }
      });
    } else {
      survey = await prisma.siteSurvey.create({
        data: {
          visitId,
          customerId: visit.customerId,
          conductedBy: (req as any).user.id,
          roofDimensions: (data.systemSizeKw ? { size: data.systemSizeKw } : {}) as any,
          roofType: data.roofType || 'Unknown',
          panelCount: data.panelCount || 0,
          inverterCount: 1,
          inverterModel: data.inverterBrand || 'Unknown',
          specialNotes: data.notes
        }
      });
    }
    
    res.json({ success: true, data: survey });
  } catch(err) { next(err); }
};

export const completeVisit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const existing = await findVisitForUser(user, req.params.id);
    assertActiveVisit(existing);
    // Once the deal is closed there is no sales outcome left to record, so the visit just ends
    const soldLead = existing.leadId
      ? await prisma.lead.findFirst({ where: { id: existing.leadId, customerId: { not: null } }, select: { customerId: true } })
      : null;
    if (existing.leadId && !soldLead) {
      throw new HttpError(400, 'OUTCOME_REQUIRED', 'Record the outcome of this sales visit to complete it');
    }

    const visit = await prisma.visit.update({
      where: { id: existing.id },
      data: { status: 'COMPLETED' }
    });

    await prisma.timelineEvent.create({
      data: {
        leadId: visit.leadId,
        customerId: visit.customerId ?? soldLead?.customerId,
        eventType: 'VISIT_COMPLETED',
        description: 'Visit completed',
        performedBy: user.id
      }
    });

    res.json({ success: true, data: visit });
  } catch(err) { next(err); }
};

// POST /api/visits/:id/outcome: ends a lead visit and moves the lead to its next stage
export const recordVisitOutcome = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const { outcome, notes, followUpDate, lostReason } = req.body;
    const visit = await findVisitForUser(user, req.params.id);
    assertActiveVisit(visit);
    if (!visit.leadId) throw new HttpError(400, 'NOT_A_LEAD_VISIT', 'Only visits to leads have a sales outcome');
    const leadId = visit.leadId;
    await assertNotCustomer(leadId);

    const result = OUTCOMES[outcome];
    if (!result) throw new HttpError(400, 'VALIDATION_ERROR', 'outcome must be AGREED, FOLLOW_UP or NOT_INTERESTED');
    const followUpAt = outcome === 'FOLLOW_UP' ? parseBookingDay(followUpDate, 'Follow-up date') : null;
    const reason = outcome === 'NOT_INTERESTED' ? lostReason?.trim() : null;
    if (outcome === 'NOT_INTERESTED' && !reason) {
      throw new HttpError(400, 'LOST_REASON_REQUIRED', 'Please give the reason this lead was lost');
    }

    let cancelled: Awaited<ReturnType<typeof cancelBookedLeadVisits>> = [];
    const lead = await prisma.$transaction(async (tx) => {
      const ended = await tx.visit.updateMany({
        where: { id: visit.id, status: { in: ['SCHEDULED', 'CHECKED_IN'] } },
        data: { status: 'COMPLETED' },
      });
      if (ended.count === 0) throw new HttpError(409, 'INVALID_STATUS', 'This visit is already completed');

      const detail = [reason, notes?.trim()].filter(Boolean).join('. ');
      const events: any[] = [{
        eventType: 'VISIT_COMPLETED',
        description: `Sales visit completed: ${result.text}${detail ? `. ${detail}` : ''}`,
        metadata: { visitId: visit.id, outcome },
      }];
      if (followUpAt) events.push(followUpEvent(followUpAt));
      for (const event of events) {
        await tx.timelineEvent.create({ data: { ...event, leadId, performedBy: user.id } });
      }

      if (result.status === 'LOST') cancelled = await cancelBookedLeadVisits(tx, leadId, user.id, 'the lead was lost');
      return tx.lead.update({ where: { id: leadId }, data: { status: result.status, lostReason: reason } });
    });
    await notifyCancelledVisits(cancelled, user.id, lead.name, 'the lead was lost');

    res.json({ success: true, data: { visitId: visit.id, lead } });
  } catch(err) { next(err); }
};

export const checkInVisit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { lat, lng } = req.body;
    if (!lat || !lng) {
      return res.status(400).json({ success: false, error: { code: 'MISSING_COORDS', message: 'Current lat and lng are required' } });
    }

    const visit = await findVisitForUser((req as any).user, req.params.id);
    
    if (visit.status === 'COMPLETED' || visit.status === 'CANCELLED') {
      return res.status(400).json({ success: false, error: { code: 'INVALID_STATUS', message: 'Visit is not active' } });
    }

    if (!visit.lat || !visit.lng) {
      return res.status(400).json({ success: false, error: { code: 'NO_TARGET_COORDS', message: 'Visit location coordinates not known' } });
    }

    const distance = haversineDistance(lat, lng, visit.lat, visit.lng);
    const requiredRadius = 200; // 200 meters

    if (distance > requiredRadius) {
      return res.json({ 
        success: true, 
        data: { canCheckIn: false, distance: Math.round(distance), required: requiredRadius } 
      });
    }

    // Within bounds, create attendance log and update visit
    await prisma.attendanceLog.create({
      data: {
        userId: (req as any).user.id,
        visitId: req.params.id,
        lat,
        lng,
        distance
      }
    });

    const updated = await prisma.visit.update({
      where: { id: req.params.id },
      data: { status: 'CHECKED_IN', checkInAt: new Date() }
    });

    res.json({ success: true, data: { canCheckIn: true, distance: Math.round(distance), visit: updated } });
  } catch(err) { next(err); }
};

export const uploadDocuments = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const visitId = req.params.id;
    const visit = await findVisitForUser((req as any).user, visitId);
    if (!visit.customerId) {
      throw new HttpError(400, 'NO_CUSTOMER_YET', 'Documents can be uploaded once the deal is closed and the customer exists');
    }
    assertActiveVisit(visit);

    const customerId = visit.customerId;
    const timestamp = Date.now();
    const uploadedDocs = [];

    // 1. Handle base64 signature
    if (req.body.signature) {
      const url = await uploadBase64ToS3(req.body.signature, `documents/${customerId}/signature/${timestamp}.png`);
      const doc = await prisma.document.create({
        data: { customerId, type: 'CUSTOMER_SIGNATURE', url, uploadedBy: (req as any).user.id }
      });
      uploadedDocs.push(doc);
    }

    // 2. Handle multipart files via Multer
    const files = req.files as { [fieldname: string]: Express.Multer.File[] };
    if (files) {
      for (const fieldName of Object.keys(files)) {
        for (const file of files[fieldName]) {
           const typeMap: any = { aadhaar_front: 'AADHAAR_FRONT', aadhaar_back: 'AADHAAR_BACK', electricity_bill: 'ELECTRICITY_BILL', site_photos: 'SITE_PHOTO' };
           const docType = typeMap[fieldName] || 'OTHER';
           const url = await uploadBufferToS3(file.buffer, `documents/${customerId}/${docType}/${timestamp}_${file.originalname}`, file.mimetype);
           
           const doc = await prisma.document.create({
             data: { customerId, type: docType, url, uploadedBy: (req as any).user.id }
           });
           uploadedDocs.push(doc);
        }
      }
    }

    res.json({ success: true, data: uploadedDocs });
  } catch (err) { next(err); }
};

export const checkInStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { lat, lng } = req.query;
    if (!lat || !lng) {
      return res.status(400).json({ success: false, error: { code: 'MISSING_COORDS', message: 'Current lat and lng are required to calculate distance' } });
    }

    const visit = await findVisitForUser((req as any).user, req.params.id);

    if (!visit.lat || !visit.lng) {
      return res.json({ success: true, data: { canCheckIn: false, distance: null, reason: 'No visit coordinates' } });
    }

    const distance = haversineDistance(Number(lat), Number(lng), visit.lat, visit.lng);
    const canCheckIn = distance <= 200;

    res.json({ success: true, data: { canCheckIn, distance: Math.round(distance), required: 200 } });
  } catch (err) { next(err); }
};

export const getSalesDashboardStats = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const now = new Date();
    const startOfToday = startOfIndiaDay(now);
    const twoWeeksAgo = new Date(startOfToday.getTime() - 13 * 24 * ONE_HOUR);

    const visitWhere: any = user.role === 'SALESPERSON' ? { assignedTo: user.id } : visitScope(user);
    const leadWhere: any = user.role === 'SALESPERSON' ? { assignedSalesperson: user.id } : {};
    if (user.dealerId) leadWhere.dealerId = user.dealerId;

    const [todayVisits, recentVisits, recentLeads, unvisitedLeads, statusGroups, monthWins, me] = await Promise.all([
      prisma.visit.findMany({
        where: { ...visitWhere, scheduledAt: { gte: startOfToday } },
        orderBy: [{ checkInAt: 'asc' }, { scheduledAt: 'asc' }],
        select: { id: true, status: true, lat: true, lng: true, checkInLat: true, checkInLng: true, scheduledAt: true, checkInAt: true },
      }),
      prisma.visit.findMany({
        where: { ...visitWhere, scheduledAt: { gte: twoWeeksAgo } },
        select: { scheduledAt: true, status: true },
      }),
      prisma.lead.findMany({
        where: { ...leadWhere, createdAt: { gte: twoWeeksAgo } },
        select: { createdAt: true },
      }),
      prisma.lead.findMany({
        where: { ...leadWhere, status: { in: ['NEW', 'FOLLOW_UP'] } },
        select: { id: true, name: true, lat: true, lng: true },
        orderBy: { createdAt: 'asc' },
        take: 25,
      }),
      prisma.lead.groupBy({ by: ['status'], where: leadWhere, _count: { _all: true } }),
      // Closing the deal creates the customer, so that is the day the lead was won
      prisma.lead.findMany({
        where: { ...leadWhere, status: 'WON', customer: { createdAt: { gte: startOfMonthInIndia(now) } } },
        select: { customerId: true },
      }),
      prisma.user.findUnique({
        where: { id: user.id },
        select: { zone: { select: { id: true, name: true, city: true, coordinates: true } } },
      }),
    ]);

    const leadCounts = Object.fromEntries(statusGroups.map((g) => [g.status, g._count._all]));
    const cancelledWins = await prisma.systemSetting.count({
      where: { key: { in: monthWins.map((l) => `CANCELLED_CUSTOMER_${l.customerId}`) } },
    });

    // Real consecutive Haversine distance across today's checked-in / completed stops
    const doneStops = todayVisits.filter((v) => v.status === 'CHECKED_IN' || v.status === 'COMPLETED');
    let metersToday = 0;
    for (let i = 1; i < doneStops.length; i++) {
      const a = doneStops[i - 1];
      const b = doneStops[i];
      const aLat = a.checkInLat ?? a.lat;
      const aLng = a.checkInLng ?? a.lng;
      const bLat = b.checkInLat ?? b.lat;
      const bLng = b.checkInLng ?? b.lng;
      if (aLat != null && aLng != null && bLat != null && bLng != null) {
        metersToday += haversineDistance(aLat, aLng, bLat, bLng);
      }
    }
    const distanceTodayKm = Math.round((metersToday / 1000) * 10) / 10;

    // Weekly activity comparison (last 7 days vs previous 7 days)
    const weeklyActivity = [];
    for (let offset = 6; offset >= 0; offset--) {
      const currDate = new Date(now.getTime() - offset * 24 * ONE_HOUR);
      const currKey = indiaDate(currDate);
      const prevKey = indiaDate(new Date(currDate.getTime() - 7 * 24 * ONE_HOUR));

      const countFor = (key: string) =>
        recentVisits.filter((v) => indiaDate(new Date(v.scheduledAt)) === key).length +
        recentLeads.filter((l) => indiaDate(new Date(l.createdAt)) === key).length;

      weeklyActivity.push({
        day: currDate.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }),
        current: countFor(currKey),
        prev: countFor(prevKey),
      });
    }

    // Closest unvisited lead based on real coordinates (from last checked-in visit or first visit with coords)
    const refStop = [...doneStops].reverse().find((s) => (s.checkInLat ?? s.lat) != null)
      || todayVisits.find((s) => s.lat != null);
    const refLat = refStop ? (refStop.checkInLat ?? refStop.lat) : null;
    const refLng = refStop ? (refStop.checkInLng ?? refStop.lng) : null;

    let closestLead: { id: string; name: string; distanceKm: number | null } | null = null;
    if (unvisitedLeads.length > 0) {
      if (refLat != null && refLng != null) {
        let bestDist = Infinity;
        for (const lead of unvisitedLeads) {
          if (lead.lat != null && lead.lng != null) {
            const dist = haversineDistance(refLat, refLng, lead.lat, lead.lng) / 1000;
            if (dist < bestDist) {
              bestDist = dist;
              closestLead = { id: lead.id, name: lead.name, distanceKm: Math.round(dist * 10) / 10 };
            }
          }
        }
      }
      if (!closestLead) {
        closestLead = { id: unvisitedLeads[0].id, name: unvisitedLeads[0].name, distanceKm: null };
      }
    }

    res.json({
      success: true,
      data: {
        distanceTodayKm,
        weeklyActivity,
        closestLead,
        leadCounts,
        wonThisMonth: monthWins.length - cancelledWins,
        zone: me?.zone ?? null,
      },
    });
  } catch (err) { next(err); }
};

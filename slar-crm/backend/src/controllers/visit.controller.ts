import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { haversineDistance, getAddressCoordinates } from '../utils/geo';
import { optimizeRoute } from '../services/route.service';
import { getIO } from '../lib/socket';
import { uploadBufferToS3, uploadBase64ToS3 } from '../utils/s3';
import { HttpError, assertNotCustomer, findLeadForUser, findSalesperson, findVisitForUser, visitScope } from '../utils/access';
import { followUpEvent, splitAddress } from '../utils/lead';

const ONE_HOUR = 60 * 60 * 1000;

const parseDate = (value: any, label: string) => {
  const date = new Date(value);
  if (!value || isNaN(date.getTime())) throw new HttpError(400, 'VALIDATION_ERROR', `${label} is not valid`);
  return date;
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
    if (assignedTo && user.role !== 'SALESPERSON') where.assignedTo = assignedTo;
    if (customerId) where.customerId = customerId;
    if (leadId) where.leadId = leadId;
    
    if (date) {
      const start = new Date(date as string);
      start.setHours(0, 0, 0, 0);
      const end = new Date(date as string);
      end.setHours(23, 59, 59, 999);
      where.scheduledAt = { gte: start, lte: end };
    }

    const visits = await prisma.visit.findMany({
      where,
      include: {
        lead: { select: { name: true, phone: true } },
        customer: { select: { name: true, phone: true } },
        assignee: { select: { name: true } }
      },
      orderBy: { scheduledAt: 'asc' }
    });

    res.json({ success: true, data: visits });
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
    const startsAt = parseDate(req.body.scheduledAt, 'Visit date');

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
          description: `${visitType === 'SALES_VISIT' ? 'Sales visit' : 'Site survey'} scheduled for ${startsAt.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}`,
          performedBy: user.id,
        },
      });
      return created;
    });

    // Notify the assignee via WebSocket
    if (assigneeId !== user.id) {
      try {
        getIO().to(`user_${assigneeId}`).emit('notification', {
          title: 'New Visit Assigned',
          message: `You have a new ${visitType} scheduled for ${startsAt.toDateString()}`,
          visitId: visit.id,
        });
      } catch (e) {} // skip if socket.io unavailable locally
    }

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
    if (!visit) return res.status(404).json({ success: false });
    res.json({ success: true, data: visit });
  } catch(err) { next(err); }
};

export const rescheduleVisit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const startsAt = parseDate(req.body.scheduledAt, 'Visit date');
    const visit = await findVisitForUser((req as any).user, req.params.id);
    assertActiveVisit(visit);

    const updated = await prisma.visit.update({
      where: { id: visit.id },
      data: { scheduledAt: startsAt, scheduledEndAt: new Date(startsAt.getTime() + ONE_HOUR) }
    });

    res.json({ success: true, data: updated });
  } catch(err) { next(err); }
};

export const cancelVisit = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const visit = await findVisitForUser((req as any).user, req.params.id);
    assertActiveVisit(visit);
    const updated = await prisma.visit.update({
      where: { id: visit.id },
      data: { status: 'CANCELLED' }
    });
    res.json({ success: true, data: updated });
  } catch(err) { next(err); }
};

export const getMyRoute = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    
    const visits = await prisma.visit.findMany({
      where: { assignedTo: user.id, status: { notIn: ['CANCELLED', 'COMPLETED'] } },
      include: {
        lead: { select: { name: true, address: true, phone: true, email: true } },
        customer: { select: { name: true, address: true, phone: true, email: true } },
      }
    });

    const route = optimizeRoute(visits);
    res.json({ success: true, data: route });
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
    if (existing.leadId) {
      throw new HttpError(400, 'OUTCOME_REQUIRED', 'Record the outcome of this sales visit to complete it');
    }

    const visit = await prisma.visit.update({
      where: { id: existing.id },
      data: { status: 'COMPLETED' }
    });

    await prisma.timelineEvent.create({
      data: {
        customerId: visit.customerId,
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
    const followUpAt = outcome === 'FOLLOW_UP' ? parseDate(followUpDate, 'Follow-up date') : null;
    const reason = outcome === 'NOT_INTERESTED' ? lostReason?.trim() : null;
    if (outcome === 'NOT_INTERESTED' && !reason) {
      throw new HttpError(400, 'LOST_REASON_REQUIRED', 'Please give the reason this lead was lost');
    }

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

      return tx.lead.update({ where: { id: leadId }, data: { status: result.status, lostReason: reason } });
    });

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

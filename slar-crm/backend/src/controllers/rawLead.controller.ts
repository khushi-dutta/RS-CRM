import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { HttpError, findSalesperson } from '../utils/access';
import { nextCode, withUniqueRetry } from '../utils/codes';

const findRawLeadForUser = async (req: AuthenticatedRequest) => {
  const where: any = { id: req.params.id };
  if (req.user?.dealerId) where.dealerId = req.user.dealerId;
  const rawLead = await prisma.rawLead.findFirst({ where });
  if (!rawLead) throw new HttpError(404, 'NOT_FOUND', 'Raw lead not found');
  return rawLead;
};

// GET /api/raw-leads
export const listRawLeads = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { status, assignedTo, source, followUpFrom, followUpTo, page = '1', limit = '20' } = req.query;
    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const where: any = {};
    if (req.user?.dealerId) where.dealerId = req.user.dealerId;
    if (status) where.status = status;
    if (assignedTo) where.assignedTo = assignedTo;
    if (source) where.source = source;
    if (followUpFrom || followUpTo) {
      where.followUpAt = {};
      if (followUpFrom) where.followUpAt.gte = new Date(followUpFrom as string);
      if (followUpTo) where.followUpAt.lte = new Date(followUpTo as string);
    }

    const [rawLeads, total] = await Promise.all([
      prisma.rawLead.findMany({
        where,
        include: { assignee: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: parseInt(limit as string),
      }),
      prisma.rawLead.count({ where }),
    ]);
    res.json({ success: true, data: { rawLeads, total, page: parseInt(page as string), limit: parseInt(limit as string) } });
  } catch (err) { next(err); }
};

// POST /api/raw-leads
export const createRawLead = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { name, phone, email, address, city, pincode, source = 'MANUAL', assignedTo, campaignId } = req.body;
    const rawLead = await prisma.rawLead.create({
      data: { name, phone, email, address, city, pincode, source, assignedTo, campaignId, dealerId: req.user?.dealerId ?? null },
    });
    res.status(201).json({ success: true, data: rawLead });
  } catch (err) { next(err); }
};

// POST /api/raw-leads/bulk
export const bulkCreateRawLeads = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const records: any[] = req.body.records || [];
    if (records.length > 5000) {
      return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'Maximum 5000 records per upload' } });
    }

    const inserted: string[] = [];
    const duplicates: string[] = [];
    const errors: { row: number; reason: string }[] = [];

    // Collect existing phones for deduplication
    const phones = records.map((r: any) => r.phone).filter(Boolean);
    const existing = await prisma.rawLead.findMany({
      where: { phone: { in: phones }, ...(req.user?.dealerId ? { dealerId: req.user.dealerId } : {}) },
      select: { phone: true },
    });
    const existingPhones = new Set(existing.map((r: { phone: string }) => r.phone));

    const toInsert: any[] = [];
    records.forEach((record: Record<string, string>, idx: number) => {
      if (!record.name || !record.phone) {
        errors.push({ row: idx + 1, reason: 'Missing required fields: name, phone' });
        return;
      }
      if (existingPhones.has(record.phone)) {
        duplicates.push(record.phone);
        return;
      }
      existingPhones.add(record.phone); // prevent intra-batch duplicates
      toInsert.push({
        name: record.name,
        phone: record.phone,
        email: record.email || null,
        address: record.address || null,
        city: record.city || null,
        pincode: record.pincode || null,
        source: record.source || 'EXCEL_UPLOAD',
        dealerId: req.user?.dealerId ?? null,
      });
    });

    if (toInsert.length > 0) {
      await prisma.rawLead.createMany({ data: toInsert });
      inserted.push(...toInsert.map((r) => r.phone));
    }

    res.json({ success: true, data: { inserted: inserted.length, duplicates: duplicates.length, errors } });
  } catch (err) { next(err); }
};

// GET /api/raw-leads/:id
export const getRawLead = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const where: any = { id: req.params.id };
    if (req.user?.dealerId) where.dealerId = req.user.dealerId;
    const rawLead = await prisma.rawLead.findFirst({ where, include: { assignee: { select: { name: true } } } });
    if (!rawLead) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
    const callLogs = await prisma.callLog.findMany({
      where: { entityType: 'RAW_LEAD', entityId: rawLead.id },
      orderBy: { createdAt: 'desc' },
      include: { caller: { select: { name: true } } },
    });
    res.json({ success: true, data: { ...rawLead, callLogs } });
  } catch (err) { next(err); }
};

// PATCH /api/raw-leads/:id
export const updateRawLead = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const where: any = { id: req.params.id };
    if (req.user?.dealerId) where.dealerId = req.user.dealerId;
    const existing = await prisma.rawLead.findFirst({ where });
    if (!existing) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
    const { status, followUpAt, assignedTo } = req.body;
    if (status && status !== existing.status && (status === 'CONVERTED' || existing.status === 'CONVERTED')) {
      throw new HttpError(409, 'USE_CONVERT', 'Conversion is done with "Convert to Lead" and cannot be undone here');
    }
    const updated = await prisma.rawLead.update({
      where: { id: req.params.id },
      data: {
        ...(status && { status }),
        ...(followUpAt && { followUpAt: new Date(followUpAt) }),
        ...(assignedTo && { assignedTo }),
      },
    });
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
};

// POST /api/raw-leads/:id/call-log
export const addCallLog = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { callType, disposition, notes, followUpAt, duration } = req.body;
    const rawLead = await findRawLeadForUser(req);
    const log = await prisma.callLog.create({
      data: {
        entityType: 'RAW_LEAD',
        entityId: req.params.id,
        calledBy: req.user!.id,
        callType,
        disposition,
        notes,
        followUpAt: followUpAt ? new Date(followUpAt) : null,
        duration: duration ? parseInt(duration) : null,
      },
    });
    // Update raw lead status based on disposition
    const statusMap: Record<string, string> = {
      FOLLOW_UP: 'FOLLOW_UP',
      NOT_INTERESTED: 'NOT_INTERESTED',
      CALL_NOT_RECEIVED: 'CALL_NOT_RECEIVED',
      WRONG_NUMBER: 'WRONG_NUMBER',
      INTERESTED: 'INTERESTED',
    };
    if (statusMap[disposition] && rawLead.status !== 'CONVERTED') {
      await prisma.rawLead.update({
        where: { id: req.params.id },
        data: {
          status: statusMap[disposition] as any,
          followUpAt: followUpAt ? new Date(followUpAt) : undefined,
        },
      });
    }
    res.status(201).json({ success: true, data: log });
  } catch (err) { next(err); }
};

// POST /api/raw-leads/:id/convert
export const convertToLead = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const rawLead = await findRawLeadForUser(req);
    const { assignedSalesperson, zoneId, notes } = req.body;

    const existingLead = await prisma.lead.findFirst({ where: { rawLeadId: rawLead.id }, select: { leadCode: true } });
    if (rawLead.status === 'CONVERTED' || existingLead) {
      throw new HttpError(400, 'ALREADY_CONVERTED', 'This lead is already converted');
    }

    const salesperson = await findSalesperson(assignedSalesperson, rawLead.dealerId);
    const zone = await prisma.zone.findUnique({ where: { id: zoneId } });
    if (!zone) throw new HttpError(400, 'INVALID_ZONE', 'Choose a valid zone');

    const prefix = `LEAD-${new Date().getFullYear()}-`;
    const lead = await withUniqueRetry((attempt) =>
      prisma.$transaction(async (tx) => {
        // Claiming the raw lead first makes a double click or a second caller lose cleanly.
        const claimed = await tx.rawLead.updateMany({
          where: { id: rawLead.id, status: { not: 'CONVERTED' } },
          data: { status: 'CONVERTED' },
        });
        if (claimed.count === 0) throw new HttpError(400, 'ALREADY_CONVERTED', 'This lead is already converted');

        const last = await tx.lead.findFirst({
          where: { leadCode: { startsWith: prefix } },
          orderBy: { createdAt: 'desc' },
          select: { leadCode: true },
        });
        const created = await tx.lead.create({
          data: {
            leadCode: nextCode(prefix, last?.leadCode, attempt),
            rawLeadId: rawLead.id,
            name: rawLead.name,
            phone: rawLead.phone,
            email: rawLead.email,
            address: rawLead.address,
            city: rawLead.city,
            pincode: rawLead.pincode,
            assignedSalesperson: salesperson.id,
            assignedCallingStaff: req.user!.role === 'CALLING_STAFF' ? req.user!.id : null,
            zoneId: zone.id,
            dealerId: rawLead.dealerId,
          },
        });
        if (notes) {
          await tx.callLog.create({
            data: {
              entityType: 'RAW_LEAD', entityId: rawLead.id, calledBy: req.user!.id,
              callType: 'OUTBOUND', disposition: 'INTERESTED', notes,
            },
          });
        }
        await tx.timelineEvent.create({
          data: {
            leadId: created.id,
            rawLeadId: rawLead.id,
            eventType: 'LEAD_CREATED',
            description: `Converted from raw lead and assigned to ${salesperson.name}${notes ? `. Call notes: ${notes}` : ''}`,
            performedBy: req.user!.id,
          },
        });
        return created;
      }),
    );

    res.status(201).json({ success: true, data: lead });
  } catch (err) { next(err); }
};

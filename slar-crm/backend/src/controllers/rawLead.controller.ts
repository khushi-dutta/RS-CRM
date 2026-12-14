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

const normalizePhone = (raw: any): string => String(raw ?? '').replace(/[\s\-()]/g, '').trim();
const phoneTail = (raw: any): string => normalizePhone(raw).replace(/\D/g, '').slice(-10);

// GET /api/raw-leads/dashboard-stats
export const getCallingDashboardStats = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const dealerFilter = req.user?.dealerId ? { dealerId: req.user.dealerId } : {};
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [grouped, callsToday] = await Promise.all([
      prisma.rawLead.groupBy({
        by: ['status'],
        where: dealerFilter,
        _count: { _all: true },
      }),
      prisma.callLog.count({
        where: {
          createdAt: { gte: startOfToday },
          ...(req.user?.role === 'CALLING_STAFF' ? { calledBy: req.user.id } : {}),
        },
      }),
    ]);

    const countMap = new Map(grouped.map((g) => [g.status, g._count._all]));
    const total = grouped.reduce((s, g) => s + g._count._all, 0);
    const converted = countMap.get('CONVERTED') || 0;
    const interested = countMap.get('INTERESTED') || 0;
    const followUp = countMap.get('FOLLOW_UP') || 0;
    const contacted = total - (countMap.get('NEW') || 0);

    res.json({
      success: true,
      data: {
        total,
        contacted,
        interested,
        followUp,
        converted,
        callsToday,
      },
    });
  } catch (err) { next(err); }
};

// POST /api/raw-leads
export const createRawLead = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { name, phone, email, address, city, pincode, source = 'MANUAL', assignedTo, campaignId } = req.body;
    const cleanPhone = normalizePhone(phone);
    const tail = phoneTail(cleanPhone);
    const dealerId = req.user?.dealerId ?? null;
    const dealerScope = dealerId ? { dealerId } : {};

    const candidates = [...new Set([cleanPhone, tail, `+91${tail}`, `91${tail}`].filter(Boolean))];
    const [inRaw, inLead, inCustomer] = await Promise.all([
      prisma.rawLead.findFirst({ where: { phone: { in: candidates }, ...dealerScope }, select: { id: true } }),
      prisma.lead.findFirst({ where: { phone: { in: candidates }, ...dealerScope }, select: { id: true } }),
      prisma.customer.findFirst({ where: { phone: { in: candidates }, ...dealerScope }, select: { id: true } }),
    ]);
    if (inRaw || inLead || inCustomer) {
      return res.status(409).json({ success: false, error: { code: 'DUPLICATE_PHONE', message: 'Phone number already exists in CRM' } });
    }

    const rawLead = await prisma.rawLead.create({
      data: { name, phone: cleanPhone, email, address, city, pincode, source, assignedTo, campaignId, dealerId },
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

    const dealerScope = req.user?.dealerId ? { dealerId: req.user.dealerId } : {};
    const phones = records.flatMap((r: any) => {
      const p = normalizePhone(r.phone);
      const t = phoneTail(p);
      return [r.phone, p, t, `+91${t}`, `91${t}`].filter(Boolean);
    });

    const [existingRaw, existingLead, existingCustomer] = await Promise.all([
      prisma.rawLead.findMany({ where: { phone: { in: phones }, ...dealerScope }, select: { phone: true } }),
      prisma.lead.findMany({ where: { phone: { in: phones }, ...dealerScope }, select: { phone: true } }),
      prisma.customer.findMany({ where: { phone: { in: phones }, ...dealerScope }, select: { phone: true } }),
    ]);

    const existingTails = new Set(
      [...existingRaw, ...existingLead, ...existingCustomer]
        .map((r: { phone: string }) => phoneTail(r.phone))
        .filter(Boolean)
    );

    const toInsert: any[] = [];
    records.forEach((record: Record<string, string>, idx: number) => {
      const cleanPhone = normalizePhone(record.phone);
      const tail = phoneTail(cleanPhone);
      if (!record.name || !cleanPhone) {
        errors.push({ row: idx + 1, reason: 'Missing required fields: name, phone' });
        return;
      }
      if (existingTails.has(tail)) {
        duplicates.push(cleanPhone);
        return;
      }
      existingTails.add(tail); // prevent intra-batch duplicates
      toInsert.push({
        name: record.name,
        phone: cleanPhone,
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

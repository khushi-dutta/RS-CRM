import { Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { HttpError, findSalesperson, parseBookingTime, parsePageParams } from '../utils/access';
import { nextCode, withUniqueRetry } from '../utils/codes';
import { startOfIndiaDay } from '../utils/india-time';
import { notifyLeadAssigned } from '../services/lead-notification.service';

const findRawLeadForUser = async (req: AuthenticatedRequest) => {
  const where: any = { id: req.params.id };
  if (req.user?.dealerId) where.dealerId = req.user.dealerId;
  const rawLead = await prisma.rawLead.findFirst({ where });
  if (!rawLead) throw new HttpError(404, 'NOT_FOUND', 'Raw lead not found');
  return rawLead;
};

/** Contacts can only join a campaign of the same dealer (or of the main company). */
const assertCampaigns = async (req: AuthenticatedRequest, ids: string[]) => {
  const found = ids.length
    ? await prisma.campaign.count({ where: { id: { in: ids }, dealerId: req.user?.dealerId ?? null } })
    : 0;
  if (found !== ids.length) throw new HttpError(400, 'INVALID_CAMPAIGN', 'Campaign not found');
};

// GET /api/raw-leads
export const listRawLeads = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { status, assignedTo, source, followUpFrom, followUpTo, openOnly } = req.query;
    const { page, limit, skip } = parsePageParams(req.query, 20);

    const where: any = {};
    if (req.user?.dealerId) where.dealerId = req.user.dealerId;
    if (status) where.status = status;
    if (assignedTo) where.assignedTo = assignedTo;
    if (source) where.source = source;
    // The ones somebody still has to call
    if (openOnly === 'true') where.status = { notIn: ['CONVERTED', 'NOT_INTERESTED', 'WRONG_NUMBER', 'DUPLICATE'] };
    const search = String(req.query.search ?? '').trim();
    if (search) {
      const text = { contains: search, mode: 'insensitive' };
      where.OR = [{ name: text }, { email: text }, { phone: { contains: search } }];
      // Phones are saved without spaces, so "98765 43210" has to match too
      if (/^[\d\s\-()+]+$/.test(search) && normalizePhone(search)) where.OR.push({ phone: { contains: normalizePhone(search) } });
    }
    if (followUpFrom || followUpTo) {
      where.followUpAt = {};
      if (followUpFrom) where.followUpAt.gte = new Date(followUpFrom as string);
      if (followUpTo) where.followUpAt.lte = new Date(followUpTo as string);
    }

    const [rawLeads, total] = await Promise.all([
      prisma.rawLead.findMany({
        where,
        include: { assignee: { select: { name: true } } },
        // Follow-ups come in the order they are due
        orderBy: followUpFrom || followUpTo ? { followUpAt: 'asc' } : { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.rawLead.count({ where }),
    ]);
    res.json({ success: true, data: { rawLeads, total, page, limit } });
  } catch (err) { next(err); }
};

const normalizePhone = (raw: any): string => String(raw ?? '').replace(/[\s\-()]/g, '').trim();
const phoneTail = (raw: any): string => normalizePhone(raw).replace(/\D/g, '').slice(-10);
/** A phone number: an optional +, then 10 to 13 digits and nothing else. */
const isValidPhone = (clean: string): boolean => /^\+?\d{10,13}$/.test(clean);

// GET /api/raw-leads/dashboard-stats
export const getCallingDashboardStats = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const dealerFilter = req.user?.dealerId ? { dealerId: req.user.dealerId } : {};
    const startOfToday = startOfIndiaDay();

    const [grouped, callsToday] = await Promise.all([
      prisma.rawLead.groupBy({
        by: ['status'],
        where: dealerFilter,
        _count: { _all: true },
      }),
      prisma.callLog.count({
        where: {
          createdAt: { gte: startOfToday },
          // Only calls made by this company's people
          caller: { dealerId: req.user?.dealerId ?? null },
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
        new: countMap.get('NEW') || 0,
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
    if (!isValidPhone(cleanPhone)) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Enter a phone number of 10 to 13 digits' } });
    }
    const tail = phoneTail(cleanPhone);
    const dealerId = req.user?.dealerId ?? null;
    if (campaignId) await assertCampaigns(req, [campaignId]);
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
    const campaignIds = [...new Set(records.map((r) => r.campaignId).filter(Boolean))].map(String);
    await assertCampaigns(req, campaignIds);
    const errors: { row: number; reason: string }[] = [];

    const dealerScope = req.user?.dealerId ? { dealerId: req.user.dealerId } : {};
    const phones = records.flatMap((r: any) => {
      const p = normalizePhone(r.phone);
      const t = phoneTail(p);
      return [r.phone, p, t, `+91${t}`, `91${t}`].filter(Boolean);
    });

    const [existingRaw, existingLead, existingCustomer] = await Promise.all([
      prisma.rawLead.findMany({ where: { phone: { in: phones }, ...dealerScope }, select: { id: true, phone: true, campaignId: true, dealerId: true } }),
      prisma.lead.findMany({ where: { phone: { in: phones }, ...dealerScope }, select: { phone: true } }),
      prisma.customer.findMany({ where: { phone: { in: phones }, ...dealerScope }, select: { phone: true } }),
    ]);

    const existingTails = new Set(
      [...existingRaw, ...existingLead, ...existingCustomer]
        .map((r: { phone: string }) => phoneTail(r.phone))
        .filter(Boolean)
    );

    // Somebody who is in the CRM already joins the campaign too, unless another campaign has them
    const dealerId = req.user?.dealerId ?? null;
    const free = new Map(existingRaw.filter((r) => !r.campaignId && r.dealerId === dealerId).map((r) => [phoneTail(r.phone), r.id]));
    const toAttach = new Map<string, string[]>();

    const toInsert: any[] = [];
    records.forEach((record: Record<string, string>, idx: number) => {
      const cleanPhone = normalizePhone(record.phone);
      const tail = phoneTail(cleanPhone);
      if (!record.name || !cleanPhone) {
        errors.push({ row: idx + 1, reason: 'Missing required fields: name, phone' });
        return;
      }
      if (!isValidPhone(cleanPhone)) {
        errors.push({ row: idx + 1, reason: `Not a phone number: ${String(record.phone).slice(0, 30)}` });
        return;
      }
      if (existingTails.has(tail)) {
        const existingId = free.get(tail);
        if (record.campaignId && existingId) {
          free.delete(tail);
          toAttach.set(record.campaignId, [...(toAttach.get(record.campaignId) ?? []), existingId]);
        }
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
        campaignId: record.campaignId || null,
        dealerId,
      });
    });

    if (toInsert.length > 0) {
      await prisma.rawLead.createMany({ data: toInsert });
      inserted.push(...toInsert.map((r) => r.phone));
    }

    let attached = 0;
    for (const [campaignId, ids] of toAttach) {
      attached += (await prisma.rawLead.updateMany({ where: { id: { in: ids }, campaignId: null }, data: { campaignId } })).count;
    }
    for (const id of campaignIds) {
      await prisma.campaign.update({ where: { id }, data: { totalContacts: await prisma.rawLead.count({ where: { campaignId: id } }) } });
    }

    res.json({ success: true, data: { inserted: inserted.length, duplicates: duplicates.length, attached, errors } });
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
        ...(followUpAt && { followUpAt: parseBookingTime(followUpAt, 'Follow-up time') }),
        ...(assignedTo && { assignedTo }),
      },
    });
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
};

// POST /api/raw-leads/:id/call-log
export const addCallLog = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { callType, disposition, notes, duration } = req.body;
    const followUpAt = req.body.followUpAt ? parseBookingTime(req.body.followUpAt, 'Follow-up time') : null;
    const rawLead = await findRawLeadForUser(req);
    const log = await prisma.callLog.create({
      data: {
        entityType: 'RAW_LEAD',
        entityId: req.params.id,
        calledBy: req.user!.id,
        callType,
        disposition,
        notes,
        followUpAt,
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
          followUpAt: followUpAt ?? undefined,
          // Whoever books the follow-up owns it if nobody else does, so the reminder reaches somebody
          ...(followUpAt && !rawLead.assignedTo ? { assignedTo: req.user!.id } : {}),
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
    await notifyLeadAssigned(salesperson.id, req.user!.id, [lead]);

    res.status(201).json({ success: true, data: lead });
  } catch (err) { next(err); }
};

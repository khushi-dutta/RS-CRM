import { NextFunction, Response } from 'express';
import { TravelLogStatus } from '@prisma/client';
import { UserRole } from '@slar-crm/shared';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';

const VALID_TRAVEL_STATUSES = new Set<string>(Object.values(TravelLogStatus));

// Helper to calculate distance
function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371; // Radius of the Earth in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c; // Distance in km
}

export const submitTravelLog = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { date, stops, notes } = req.body;
    const userId = req.user!.id;

    if (!stops || !Array.isArray(stops) || stops.length < 2) {
      return res.status(400).json({ success: false, message: 'At least a start and an end point are required.' });
    }

    const parsedDate = new Date(date);
    if (!date || Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ success: false, message: 'A valid date is required.' });
    }

    const dayKey = parsedDate.toISOString().slice(0, 10);
    const startOfDay = new Date(`${dayKey}T00:00:00.000Z`);
    const endOfDay = new Date(`${dayKey}T23:59:59.999Z`);

    // Allow only one non-rejected claim per employee per day
    const existingClaim = await prisma.travelLog.findFirst({
      where: {
        userId,
        date: { gte: startOfDay, lte: endOfDay },
        status: { not: TravelLogStatus.REJECTED },
      },
      select: { id: true, status: true },
    });
    if (existingClaim) {
      return res.status(409).json({
        success: false,
        message: 'Only one petrol claim per day is allowed.',
      });
    }

    // Load petrol rate, office location, and employee's real visits for that day
    let petrolRate = 5;
    let officeLat = 28.7041;
    let officeLng = 77.1025;
    const [rateSetting, latSetting, lngSetting, visits] = await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: 'PETROL_RATE_PER_KM' } }),
      prisma.systemSetting.findUnique({ where: { key: 'OFFICE_LAT' } }),
      prisma.systemSetting.findUnique({ where: { key: 'OFFICE_LNG' } }),
      prisma.visit.findMany({
        where: {
          assignedTo: userId,
          OR: [
            { scheduledAt: { gte: startOfDay, lte: endOfDay } },
            { checkInAt: { gte: startOfDay, lte: endOfDay } },
          ],
        },
        select: {
          id: true,
          status: true,
          lat: true,
          lng: true,
          checkInLat: true,
          checkInLng: true,
          lead: { select: { name: true } },
          customer: { select: { name: true } },
        },
      }),
    ]);

    if (rateSetting && !isNaN(parseFloat(rateSetting.value))) {
      petrolRate = parseFloat(rateSetting.value);
    }
    if (latSetting && !isNaN(parseFloat(latSetting.value))) {
      officeLat = parseFloat(latSetting.value);
    }
    if (lngSetting && !isNaN(parseFloat(lngSetting.value))) {
      officeLng = parseFloat(lngSetting.value);
    }

    const VISIT_MATCH_RADIUS_KM = 0.3; // 300m tolerance

    // Calculate total distance and compare stops against real visits
    let totalDistanceKm = 0;
    let verifiedStops = 0;
    let unverifiedStops = 0;
    const routeDetails = [];
    
    for (let i = 0; i < stops.length; i++) {
      const current = stops[i];
      if (typeof current?.lat !== 'number' || typeof current?.lng !== 'number') {
        return res.status(400).json({ success: false, message: 'Each stop must include numeric lat and lng.' });
      }
      let distanceToThis = 0;
      
      if (i > 0) {
        const prev = stops[i - 1];
        distanceToThis = haversineDistance(prev.lat, prev.lng, current.lat, current.lng);
        totalDistanceKm += distanceToThis;
      }

      let matchedVisit: any = null;
      let minDistKm = Infinity;
      for (const v of visits) {
        const vLat = v.checkInLat ?? v.lat;
        const vLng = v.checkInLng ?? v.lng;
        if (typeof vLat !== 'number' || typeof vLng !== 'number') continue;
        const dist = haversineDistance(current.lat, current.lng, vLat, vLng);
        if (dist <= VISIT_MATCH_RADIUS_KM && dist < minDistKm) {
          minDistKm = dist;
          matchedVisit = v;
        }
      }

      const officeDistKm = haversineDistance(current.lat, current.lng, officeLat, officeLng);
      let verificationStatus: 'VERIFIED' | 'SCHEDULED_ONLY' | 'OFFICE' | 'UNVERIFIED' = 'UNVERIFIED';
      if (matchedVisit) {
        verificationStatus =
          matchedVisit.status === 'CHECKED_IN' || matchedVisit.status === 'COMPLETED'
            ? 'VERIFIED'
            : 'SCHEDULED_ONLY';
        if (verificationStatus === 'VERIFIED') verifiedStops++;
        else unverifiedStops++;
      } else if (officeDistKm <= VISIT_MATCH_RADIUS_KM) {
        verificationStatus = 'OFFICE';
      } else {
        unverifiedStops++;
      }
      
      routeDetails.push({
        ...current,
        distanceFromPrev: distanceToThis,
        verificationStatus,
        matchedVisitId: matchedVisit?.id ?? null,
        matchedVisitName: matchedVisit?.customer?.name || matchedVisit?.lead?.name || null,
        distanceFromVisitMeters: matchedVisit ? Math.round(minDistKm * 1000) : null,
      });
    }

    const petrolAmount = totalDistanceKm * petrolRate;

    const log = await prisma.travelLog.create({
      data: {
        userId,
        date: startOfDay,
        totalDistanceKm,
        petrolAmount,
        routeDetails,
        notes
      }
    });

    res.status(201).json({
      success: true,
      data: {
        ...log,
        verificationSummary: {
          totalStops: stops.length,
          verifiedStops,
          unverifiedStops,
          realVisitsCount: visits.length,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

export const getTravelLogs = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { month, year, userId, status } = req.query;
    const actor = req.user!;
    const isApprover = actor.role === UserRole.ADMIN || actor.role === UserRole.ACCOUNTANT;

    const where: any = {};

    if (!isApprover) {
      if (userId && userId !== actor.id) {
        return res.status(403).json({ success: false, message: 'You can only view your own travel logs.' });
      }
      where.userId = actor.id;
    } else {
      if (userId) {
        where.userId = String(userId);
      }
      if (actor.dealerId) {
        where.user = { dealerId: actor.dealerId };
      }
    }
    
    if (status) {
      where.status = status;
    }

    if (month && year) {
      const m = Number(month);
      const y = Number(year);
      if (Number.isNaN(m) || Number.isNaN(y) || m < 1 || m > 12) {
        return res.status(400).json({ success: false, message: 'Invalid month or year.' });
      }
      const startDate = new Date(y, m - 1, 1);
      const endDate = new Date(y, m, 0, 23, 59, 59);
      where.date = {
        gte: startDate,
        lte: endDate,
      };
    }

    const logs = await prisma.travelLog.findMany({
      where,
      include: {
        user: {
          select: { id: true, name: true, email: true, role: true }
        }
      },
      orderBy: { date: 'desc' }
    });

    res.json({ success: true, data: logs });
  } catch (err) {
    next(err);
  }
};

export const updateTravelLogStatus = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const actor = req.user!;

    if (!status || !VALID_TRAVEL_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    const existing = await prisma.travelLog.findUnique({
      where: { id },
      include: { user: { select: { dealerId: true } } },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Travel log not found' });
    }
    if (actor.dealerId && existing.user?.dealerId !== actor.dealerId) {
      return res.status(404).json({ success: false, message: 'Travel log not found' });
    }
    if (existing.userId === actor.id) {
      return res.status(403).json({ success: false, message: 'You cannot approve or reject your own travel claim' });
    }

    const log = await prisma.travelLog.update({
      where: { id },
      data: { status }
    });

    res.json({ success: true, data: log });
  } catch (err) {
    next(err);
  }
};

export const bulkUpdateStatus = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { logIds, status } = req.body;
    const actor = req.user!;

    if (!logIds || !Array.isArray(logIds) || logIds.length === 0) {
      return res.status(400).json({ success: false, message: 'logIds array is required' });
    }
    if (!status || !VALID_TRAVEL_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    const targetLogs = await prisma.travelLog.findMany({
      where: { id: { in: logIds } },
      include: { user: { select: { dealerId: true } } },
    });

    if (actor.dealerId && targetLogs.some((l) => l.user?.dealerId !== actor.dealerId)) {
      return res.status(403).json({ success: false, message: 'Cannot update travel claims belonging to another dealer' });
    }
    if (targetLogs.some((l) => l.userId === actor.id)) {
      return res.status(403).json({ success: false, message: 'You cannot approve or reject your own travel claim' });
    }

    const result = await prisma.travelLog.updateMany({
      where: { id: { in: logIds } },
      data: { status }
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

export const deleteTravelLog = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const actor = req.user!;

    const existing = await prisma.travelLog.findUnique({
      where: { id },
      include: { user: { select: { dealerId: true } } },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Travel log not found' });
    }
    if (actor.dealerId && existing.user?.dealerId !== actor.dealerId) {
      return res.status(404).json({ success: false, message: 'Travel log not found' });
    }

    const isOwnerPending = existing.userId === actor.id && existing.status === 'PENDING';
    const isAdmin = actor.role === UserRole.ADMIN;
    if (!isOwnerPending && !isAdmin) {
      return res.status(403).json({ success: false, message: 'You are not allowed to delete this travel log' });
    }

    await prisma.travelLog.delete({
      where: { id }
    });

    res.json({ success: true, message: 'Travel log deleted' });
  } catch (err) {
    next(err);
  }
};

export const updateSegmentStatus = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { id, index } = req.params;
    const { status } = req.body;
    const actor = req.user!;

    if (!status || !VALID_TRAVEL_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    const log = await prisma.travelLog.findUnique({
      where: { id },
      include: { user: { select: { dealerId: true } } },
    });
    if (!log) {
      return res.status(404).json({ success: false, message: 'Log not found' });
    }
    if (actor.dealerId && log.user?.dealerId !== actor.dealerId) {
      return res.status(404).json({ success: false, message: 'Log not found' });
    }
    if (log.userId === actor.id) {
      return res.status(403).json({ success: false, message: 'You cannot approve or reject your own travel claim' });
    }

    const routeDetails = log.routeDetails as any[];
    const idx = parseInt(index, 10);
    
    if (!routeDetails || Number.isNaN(idx) || !routeDetails[idx]) {
      return res.status(400).json({ success: false, message: 'Segment not found' });
    }

    routeDetails[idx].status = status;

    // Check overall status based on segments
    let allResolved = true;
    let anyApproved = false;
    let anyRejected = false;
    
    for (let i = 1; i < routeDetails.length; i++) {
      const s = routeDetails[i].status || 'PENDING';
      if (s === 'PENDING') allResolved = false;
      if (s === 'APPROVED') anyApproved = true;
      if (s === 'REJECTED') anyRejected = true;
    }

    let newStatus = log.status;
    if (allResolved) {
      if (anyApproved) newStatus = 'APPROVED';
      else if (anyRejected) newStatus = 'REJECTED';
    } else {
      newStatus = 'PENDING';
    }

    const updatedLog = await prisma.travelLog.update({
      where: { id },
      data: { 
        routeDetails,
        status: newStatus 
      }
    });

    res.json({ success: true, data: updatedLog });
  } catch (err) {
    next(err);
  }
};

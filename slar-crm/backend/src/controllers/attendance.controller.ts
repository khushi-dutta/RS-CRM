import { Response } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { getOfficeLocation } from '../services/settings.service';
import { indiaDate, indiaDayRange, indiaYearMonth } from '../utils/india-time';

// Haversine formula to calculate distance between two lat/lng points in meters
function getDistanceInMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const p1 = lat1 * Math.PI / 180;
  const p2 = lat2 * Math.PI / 180;
  const dp = (lat2 - lat1) * Math.PI / 180;
  const dl = (lon2 - lon1) * Math.PI / 180;

  const a = Math.sin(dp / 2) * Math.sin(dp / 2) +
            Math.cos(p1) * Math.cos(p2) *
            Math.sin(dl / 2) * Math.sin(dl / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

export const markAttendance = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { lat, lng } = req.body;
    const userId = req.user?.id;
    const userRole = req.user?.role;

    if (!userId || lat === undefined || lng === undefined) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }

    const todayString = indiaDate();

    // Check if already marked for today
    const existing = await prisma.dailyAttendance.findUnique({
      where: { userId_date: { userId, date: todayString } }
    });

    if (existing && (existing.status === 'PRESENT' || existing.status === 'HALF_DAY')) {
      return res.json({ success: true, message: 'Attendance already marked for today', data: existing });
    }
    // Leave that was recorded stays leave; an admin changes it if the person works after all
    if (existing && (existing.status === 'LEAVE' || existing.status === 'PAID_LEAVE')) {
      return res.status(409).json({
        success: false,
        message: 'You are on leave today. If you are working, ask your admin to change it.',
        data: existing,
      });
    }

    // 1. Get Office Location
    const office = await getOfficeLocation(req.user?.dealerId ?? null);

    let locationType = '';

    if (office && getDistanceInMeters(lat, lng, office.lat, office.lng) <= 200) {
      locationType = 'OFFICE';
    } else {
      // 2. Check Sites if not near office
      // User requested Salesperson AND Installation to be able to mark at sites.
      if (userRole && ['SALESPERSON', 'INSTALLATION', 'DOCUMENTATION'].includes(userRole)) {
        // Find visits scheduled for today for this user
        const { start: startOfDay, end: endOfDay } = indiaDayRange(todayString);

        const todayVisits = await prisma.visit.findMany({
          where: {
            assignedTo: userId,
            scheduledAt: {
              gte: startOfDay,
              lte: endOfDay
            }
          }
        });

        for (const visit of todayVisits) {
          if (visit.lat && visit.lng) {
            const dist = getDistanceInMeters(lat, lng, visit.lat, visit.lng);
            if (dist <= 200) {
              locationType = 'SITE';
              break;
            }
          }
        }
      }
    }

    if (!locationType && !office) {
      return res.status(409).json({
        success: false,
        message: req.user?.dealerId
          ? 'The office location is not set yet. Ask your dealer admin to save it under Company.'
          : 'The office location is not set yet. Ask an admin to save it under Settings.',
      });
    }

    if (!locationType) {
      return res.status(403).json({ 
        success: false, 
        message: 'You are not within 200 meters of the office or any scheduled site.' 
      });
    }

    // Mark present
    const attendance = await prisma.dailyAttendance.upsert({
      where: { userId_date: { userId, date: todayString } },
      update: {
        status: 'PRESENT',
        checkInAt: new Date(),
        lat,
        lng,
        locationType
      },
      create: {
        userId,
        date: todayString,
        status: 'PRESENT',
        checkInAt: new Date(),
        lat,
        lng,
        locationType
      }
    });

    res.json({ success: true, message: `Attendance marked successfully at ${locationType}`, data: attendance });

  } catch (error: any) {
    console.error('Error marking attendance:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const getAttendanceMatrix = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { month, year } = req.query; // optional

    const now = indiaYearMonth();
    const m = month ? parseInt(month as string) : now.month;
    const y = year ? parseInt(year as string) : now.year;
    if (!(m >= 1 && m <= 12) || !(y >= 2000 && y <= 2100)) {
      return res.status(400).json({ success: false, message: 'Valid month and year required' });
    }

    // YYYY-MM prefix
    const monthPrefix = `${y}-${m.toString().padStart(2, '0')}`;
    const monthStart = new Date(`${monthPrefix}-01T00:00:00.000+05:30`);

    // Each company sees only its own people; the main company is the one without a dealer
    const users = await prisma.user.findMany({
      where: {
        dealerId: req.user?.dealerId ?? null,
        // People who left during this month still have days in it
        OR: [{ isActive: true }, { updatedAt: { gte: monthStart } }],
      },
      select: { id: true, name: true, role: true, isActive: true, createdAt: true }
    });

    const userIds = users.map((u) => u.id);
    const attendances = userIds.length
      ? await prisma.dailyAttendance.findMany({
          where: {
            userId: { in: userIds },
            date: {
              startsWith: monthPrefix
            }
          }
        })
      : [];

    // Group by User
    const matrix: any = {};
    users.forEach(u => {
      matrix[u.id] = {
        user: u,
        records: {} // map of day (1-31) to status
      };
    });

    attendances.forEach(att => {
      if (matrix[att.userId]) {
        // att.date is YYYY-MM-DD
        const day = parseInt(att.date.split('-')[2]);
        matrix[att.userId].records[day] = att;
      }
    });

    res.json({ success: true, data: Object.values(matrix) });
  } catch (error: any) {
    console.error('Error fetching matrix:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

const ALLOWED_MANUAL_STATUSES = new Set(['PRESENT', 'HALF_DAY', 'LEAVE', 'PAID_LEAVE', 'ABSENT']);

export const recordAttendanceStatus = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId, date, status } = req.body;
    if (!userId || !date || !status || !ALLOWED_MANUAL_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: 'Valid userId, date (YYYY-MM-DD), and status are required' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      return res.status(400).json({ success: false, message: 'date must be YYYY-MM-DD' });
    }

    // 2026-02-30 would quietly become 2 March
    const parsed = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      return res.status(400).json({ success: false, message: 'date is not a real day' });
    }

    const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, dealerId: true } });
    // Each company records only its own people
    if (!target || target.dealerId !== (req.user?.dealerId ?? null)) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const notes = typeof req.body.notes === 'string' ? req.body.notes.trim().slice(0, 500) || null : undefined;
    const record = await prisma.dailyAttendance.upsert({
      where: { userId_date: { userId, date } },
      update: { status, locationType: 'MANUAL', ...(notes !== undefined && { notes }) },
      create: { userId, date, status, locationType: 'MANUAL', notes: notes ?? null },
    });

    res.json({ success: true, data: record });
  } catch (error: any) {
    console.error('Error recording attendance status:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

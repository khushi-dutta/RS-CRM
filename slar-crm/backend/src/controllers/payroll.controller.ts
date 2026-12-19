import { Response } from 'express';
import dayjs from 'dayjs';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { getPayrollSettings } from '../services/settings.service';
import { indiaDate } from '../utils/india-time';

export const calculatePayroll = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { month, year } = req.query;

    if (!month || !year) {
      return res.status(400).json({ success: false, message: 'Month and year required' });
    }

    const m = parseInt(month as string, 10);
    const y = parseInt(year as string, 10);
    if (Number.isNaN(m) || Number.isNaN(y) || m < 1 || m > 12) {
      return res.status(400).json({ success: false, message: 'Valid month and year required' });
    }

    // Built from the first of the month: setting the month on the 31st would roll into the next one
    const targetMonth = dayjs(`${y}-${String(m).padStart(2, "0")}-01`);
    const daysInMonth = targetMonth.daysInMonth();
    const prefix = `${y}-${m.toString().padStart(2, '0')}`;
    const todayStr = indiaDate();
    const monthStart = new Date(`${prefix}-01T00:00:00.000+05:30`);

    // 1. Identify weekend dates in this month
    const weekendDates = new Set<string>();
    for (let i = 1; i <= daysInMonth; i++) {
      const d = targetMonth.date(i);
      if (d.day() === 0 || d.day() === 6) {
        weekendDates.add(d.format('YYYY-MM-DD'));
      }
    }
    const weekends = weekendDates.size;

    // 2. Fetch holidays for this month and exclude weekend holidays so they are not subtracted twice
    const holidays = await prisma.holiday.findMany({
      where: { date: { startsWith: prefix } },
    });
    const holidayDates = new Set(holidays.map((h) => h.date));
    const weekdayHolidays = Array.from(holidayDates).filter((d) => !weekendDates.has(d)).length;

    // 3. Working days in month & elapsed working days before today (future days are never marked absent)
    const workingDates: string[] = [];
    for (let i = 1; i <= daysInMonth; i++) {
      const dateStr = targetMonth.date(i).format('YYYY-MM-DD');
      if (!weekendDates.has(dateStr) && !holidayDates.has(dateStr)) workingDates.push(dateStr);
    }
    const workingDays = workingDates.length;
    const elapsedWorkingDays = workingDates.filter((d) => d < todayStr).length;

    // 4. Load configurable payroll rules & active users (dealer-scoped)
    // The main company pays its own staff, each dealer its own
    const [payrollSettings, users] = await Promise.all([
      getPayrollSettings(),
      prisma.user.findMany({
        where: {
          dealerId: req.user?.dealerId ?? null,
          // Somebody who left during the month is paid for the days they were here
          OR: [{ isActive: true }, { updatedAt: { gte: monthStart } }],
          createdAt: { lt: new Date(`${targetMonth.add(1, 'month').format('YYYY-MM')}-01T00:00:00.000+05:30`) },
        },
        select: { id: true, name: true, role: true, monthlySalary: true, isActive: true, createdAt: true, updatedAt: true },
      }),
    ]);

    // 5. Fetch attendance records for those users in this month
    const userIds = users.map((u) => u.id);
    const attendances = userIds.length
      ? await prisma.dailyAttendance.findMany({
          where: {
            userId: { in: userIds },
            date: { startsWith: prefix },
            status: { in: ['PRESENT', 'HALF_DAY', 'LEAVE', 'PAID_LEAVE'] },
          },
        })
      : [];

    const statsByUser = new Map<
      string,
      { regularPresent: number; halfDays: number; leaveDays: number; weekendHolidayWork: number }
    >();

    for (const a of attendances) {
      const bucket = statsByUser.get(a.userId) ?? {
        regularPresent: 0,
        halfDays: 0,
        leaveDays: 0,
        weekendHolidayWork: 0,
      };
      const isNonWorkingDay = weekendDates.has(a.date) || holidayDates.has(a.date);

      if (isNonWorkingDay) {
        if (a.status === 'PRESENT') {
          bucket.weekendHolidayWork += 1;
        } else if (a.status === 'HALF_DAY') {
          bucket.weekendHolidayWork += payrollSettings.halfDayCredit;
        }
      } else {
        if (a.status === 'PRESENT') {
          bucket.regularPresent += 1;
        } else if (a.status === 'HALF_DAY') {
          bucket.halfDays += 1;
        } else if (a.status === 'LEAVE' || a.status === 'PAID_LEAVE') {
          bucket.leaveDays += 1;
        }
      }

      statsByUser.set(a.userId, bucket);
    }

    const payroll = users.map((user) => {
      const baseSalary = user.monthlySalary || 0;
      const dailyRate = workingDays > 0 ? baseSalary / workingDays : 0;
      const u = statsByUser.get(user.id) ?? {
        regularPresent: 0,
        halfDays: 0,
        leaveDays: 0,
        weekendHolidayWork: 0,
      };

      // Days before joining or after leaving are not this person's working days. Today counts once it is recorded.
      const joinedOn = indiaDate(user.createdAt);
      const leftOn = user.isActive ? null : indiaDate(user.updatedAt);
      const recordedToday = attendances.some((a) => a.userId === user.id && a.date === todayStr);
      const inService = (d: string) => d >= joinedOn && (!leftOn || d <= leftOn);
      const ownWorkingDays = workingDates.filter(inService).length;
      const ownElapsed = workingDates.filter((d) => inService(d) && (d < todayStr || (d === todayStr && recordedToday))).length;

      const paidLeaveDays = Math.min(u.leaveDays, payrollSettings.paidLeaveDaysPerMonth);
      const unpaidLeaveDays = Math.max(0, u.leaveDays - paidLeaveDays);
      const creditedWorkingDays = Math.min(
        ownElapsed,
        u.regularPresent + u.halfDays * payrollSettings.halfDayCredit + paidLeaveDays
      );

      const absentDays = Math.max(0, Number((ownElapsed - creditedWorkingDays).toFixed(2)));
      const deductions = absentDays * dailyRate;
      const overtimePay = u.weekendHolidayWork * dailyRate * payrollSettings.weekendWorkMultiplier;
      // Paid for the working days they belonged to the company, less the days they missed
      const earnedBase = baseSalary * (workingDays > 0 ? ownWorkingDays / workingDays : 0);
      const finalPayout = Math.max(0, earnedBase - deductions + overtimePay);

      return {
        userId: user.id,
        name: user.name,
        role: user.role,
        monthlySalary: baseSalary,
        dailyRate: Math.round(dailyRate),
        workingDays: ownWorkingDays,
        elapsedWorkingDays: ownElapsed,
        joinedOn,
        leftOn,
        presentDays: u.regularPresent,
        halfDays: u.halfDays,
        paidLeaveDays,
        unpaidLeaveDays,
        weekendHolidayDays: u.weekendHolidayWork,
        absentDays,
        deductions: Math.round(deductions),
        overtimePay: Math.round(overtimePay),
        finalPayout: Math.round(finalPayout),
      };
    });

    res.json({
      success: true,
      data: {
        payroll,
        rules: payrollSettings,
        stats: {
          daysInMonth,
          weekends,
          holidayCount: holidays.length,
          weekdayHolidays,
          workingDays,
          elapsedWorkingDays,
        },
      },
    });
  } catch (error) {
    console.error('Error calculating payroll:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

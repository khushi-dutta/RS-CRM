import { Response } from 'express';
import dayjs from 'dayjs';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { getPayrollSettings } from '../services/settings.service';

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

    const targetMonth = dayjs().year(y).month(m - 1).startOf('month');
    const daysInMonth = targetMonth.daysInMonth();
    const prefix = `${y}-${m.toString().padStart(2, '0')}`;
    const todayStr = dayjs().format('YYYY-MM-DD');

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

    // 3. Working days in month & elapsed working days up to today (future days are never marked absent)
    let workingDays = 0;
    let elapsedWorkingDays = 0;
    for (let i = 1; i <= daysInMonth; i++) {
      const dateStr = targetMonth.date(i).format('YYYY-MM-DD');
      const isWorkingDay = !weekendDates.has(dateStr) && !holidayDates.has(dateStr);
      if (isWorkingDay) {
        workingDays++;
        if (dateStr <= todayStr) {
          elapsedWorkingDays++;
        }
      }
    }

    // 4. Load configurable payroll rules & active users (dealer-scoped)
    const dealerFilter = req.user?.dealerId ? { dealerId: req.user.dealerId } : {};
    const [payrollSettings, users] = await Promise.all([
      getPayrollSettings(),
      prisma.user.findMany({
        where: { isActive: true, ...dealerFilter },
        select: { id: true, name: true, role: true, monthlySalary: true },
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

      const paidLeaveDays = Math.min(u.leaveDays, payrollSettings.paidLeaveDaysPerMonth);
      const unpaidLeaveDays = Math.max(0, u.leaveDays - paidLeaveDays);
      const creditedWorkingDays = Math.min(
        elapsedWorkingDays,
        u.regularPresent + u.halfDays * payrollSettings.halfDayCredit + paidLeaveDays
      );

      const absentDays = Math.max(0, Number((elapsedWorkingDays - creditedWorkingDays).toFixed(2)));
      const deductions = absentDays * dailyRate;
      const overtimePay = u.weekendHolidayWork * dailyRate * payrollSettings.weekendWorkMultiplier;
      const finalPayout = Math.max(0, baseSalary - deductions + overtimePay);

      return {
        userId: user.id,
        name: user.name,
        role: user.role,
        monthlySalary: baseSalary,
        dailyRate: Math.round(dailyRate),
        workingDays,
        elapsedWorkingDays,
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

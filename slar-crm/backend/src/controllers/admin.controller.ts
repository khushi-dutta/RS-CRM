import os from 'os';
import { Response } from 'express';
import { UserRole } from '@slar-crm/shared';
import { prisma, redis, redisAvailable } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { createTemporaryPassword } from '../utils/temporary-password';
import {
  clearDeactivated,
  invalidateUserSessions,
  setMustChangePassword,
} from '../services/user-security.service';
import {
  getCompanyProfile,
  getFinanceSettings,
  getPayrollSettings,
  getSlaSettings,
  saveCompanyProfile,
  saveFinanceSettings,
  savePayrollSettings,
  saveSlaSettings,
} from '../services/settings.service';
import { HttpError, parsePageParams } from '../utils/access';

const VALID_ROLES = new Set<string>(Object.values(UserRole));

// ===================================
// USER MANAGEMENT ENDPOINTS
// ===================================

export const getUsers = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { page, limit, skip } = parsePageParams(req.query, 200);
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        select: {
          id: true, name: true, email: true, phone: true, role: true,
          isActive: true, lastLoginAt: true, dealerId: true, zoneId: true, monthlySalary: true,
          zone: { select: { id: true, name: true } },
          dealer: { select: { id: true, companyName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.user.count(),
    ]);
    res.json({ success: true, data: users, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const createUser = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, phone, role, dealerId, zoneId, monthlySalary } = req.body;
    const email = req.body.email?.trim().toLowerCase(); // login looks emails up in lower case

    if (!name || !String(name).trim() || !email) {
      return res.status(400).json({ success: false, error: 'Name and email are required' });
    }
    if (!role || !VALID_ROLES.has(role)) {
      return res.status(400).json({ success: false, error: 'Invalid role' });
    }

    const cleanDealerId = dealerId ? String(dealerId).trim() : null;
    const cleanZoneId = zoneId ? String(zoneId).trim() : null;

    if ((role === UserRole.DEALER_ADMIN || role === UserRole.DEALER_STAFF) && !cleanDealerId) {
      return res.status(400).json({ success: false, error: 'Dealer is required for dealer roles' });
    }
    if (cleanDealerId) {
      const dealer = await prisma.dealer.findUnique({ where: { id: cleanDealerId }, select: { id: true, isActive: true } });
      if (!dealer || !dealer.isActive) {
        return res.status(400).json({ success: false, error: 'Invalid or inactive dealer' });
      }
    }

    if (role === UserRole.SALESPERSON && !cleanZoneId) {
      return res.status(400).json({ success: false, error: 'Zone is required for salespeople' });
    }
    if (cleanZoneId) {
      const zone = await prisma.zone.findUnique({ where: { id: cleanZoneId }, select: { id: true } });
      if (!zone) {
        return res.status(400).json({ success: false, error: 'Invalid zone' });
      }
    }

    // Check email
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return res.status(400).json({ success: false, error: 'Email already in use' });

    const temporary = await createTemporaryPassword();

    const user = await prisma.user.create({
      data: {
        name: String(name).trim(),
        email,
        phone: phone || '',
        role,
        password: temporary.hash,
        dealerId: cleanDealerId,
        zoneId: cleanZoneId,
        isActive: true,
        monthlySalary: monthlySalary ? parseFloat(monthlySalary) : 0
      },
      include: {
        zone: { select: { id: true, name: true } },
        dealer: { select: { id: true, companyName: true } },
      },
    });

    await setMustChangePassword(user.id, true);

    // The only time anyone sees this password: the admin passes it on
    const { password: _hash, ...data } = user;
    res.json({ success: true, data, message: 'User created', temporaryPassword: temporary.password });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const updateUser = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { name, email, phone, role, dealerId, zoneId, isActive, monthlySalary } = req.body;
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, error: 'User not found' });

    if (role !== undefined && !VALID_ROLES.has(role)) {
      return res.status(400).json({ success: false, error: 'Invalid role' });
    }

    const nextRole = role ?? existing.role;
    const nextDealerId = dealerId !== undefined ? (dealerId ? String(dealerId).trim() : null) : existing.dealerId;
    const nextZoneId = zoneId !== undefined ? (zoneId ? String(zoneId).trim() : null) : existing.zoneId;

    if ((nextRole === UserRole.DEALER_ADMIN || nextRole === UserRole.DEALER_STAFF) && !nextDealerId) {
      return res.status(400).json({ success: false, error: 'Dealer is required for dealer roles' });
    }
    if (dealerId !== undefined && nextDealerId) {
      const dealer = await prisma.dealer.findUnique({ where: { id: nextDealerId }, select: { id: true, isActive: true } });
      if (!dealer || !dealer.isActive) {
        return res.status(400).json({ success: false, error: 'Invalid or inactive dealer' });
      }
    }
    if (zoneId !== undefined && nextZoneId) {
      const zone = await prisma.zone.findUnique({ where: { id: nextZoneId }, select: { id: true } });
      if (!zone) {
        return res.status(400).json({ success: false, error: 'Invalid zone' });
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { 
        name,
        email: email?.trim().toLowerCase(),
        phone,
        role,
        ...(dealerId !== undefined && { dealerId: nextDealerId }),
        ...(zoneId !== undefined && { zoneId: nextZoneId }),
        isActive,
        ...(monthlySalary !== undefined && { monthlySalary: parseFloat(monthlySalary) })
      },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        role: true,
        dealerId: true,
        zoneId: true,
        zone: { select: { id: true, name: true } },
        dealer: { select: { id: true, companyName: true } },
        isActive: true,
        language: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        profilePhoto: true,
        monthlySalary: true,
      },
    });

    if (isActive === false) {
      await invalidateUserSessions(id, { isDeactivated: true });
    } else if (isActive === true && !existing.isActive) {
      await clearDeactivated(id);
    } else if ((role !== undefined && role !== existing.role) || (dealerId !== undefined && dealerId !== existing.dealerId)) {
      await invalidateUserSessions(id);
    }

    res.json({ success: true, data: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const deleteUser = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (id === req.user?.id) {
      return res.status(400).json({ success: false, error: 'You cannot deactivate your own account' });
    }
    const { reassignSalespersonId, reassignDocId, reassignInstallerId } = req.body || {};
    
    // Run in transaction
    await prisma.$transaction(async (tx) => {
      const targetUser = await tx.user.findUnique({ where: { id } });
      if (!targetUser) throw new Error('User not found');

      // Reassign specific customers mathematically depending on user role
      if (targetUser.role === 'SALESPERSON' && reassignSalespersonId) {
        await tx.customer.updateMany({
           where: { assignedSalesperson: id, status: { not: 'COMPLETED' } },
           data: { assignedSalesperson: reassignSalespersonId }
        });
      } else if (targetUser.role === 'DOCUMENTATION' && reassignDocId) {
        await tx.customer.updateMany({
           where: { assignedDocumentation: id, status: { not: 'COMPLETED' } },
           data: { assignedDocumentation: reassignDocId }
        });
      } else if (targetUser.role === 'INSTALLATION' && reassignInstallerId) {
        await tx.customer.updateMany({
           where: { assignedInstallation: id, status: { not: 'COMPLETED' } },
           data: { assignedInstallation: reassignInstallerId }
        });
      }

      // Soft delete
      await tx.user.update({
        where: { id },
        data: { isActive: false }
      });
    });

    await invalidateUserSessions(id, { isDeactivated: true });

    res.json({ success: true, message: 'User deactivated and tasks reassigned' });
  } catch (err: any) {
    res.status(err.message === 'User not found' ? 404 : 500).json({ success: false, error: err.message });
  }
};

export const resetPassword = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const temporary = await createTemporaryPassword();

    await prisma.user.update({
      where: { id },
      data: { password: temporary.hash }
    });

    await invalidateUserSessions(id, { mustChangePassword: true });

    // The only time anyone sees this password: the admin passes it on
    res.json({ success: true, message: 'Password reset', temporaryPassword: temporary.password });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};


// ===================================
// DEALER MANAGEMENT ENDPOINTS
// ===================================

export const getDealers = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealers = await prisma.dealer.findMany({
      include: {
        adminUser: { select: { id: true, name: true, email: true } },
        _count: { select: { users: true, customers: true, leads: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const dealerIds = dealers.map((d) => d.id);
    const paidInvoices = dealerIds.length
      ? await prisma.invoice.findMany({
          where: { customer: { dealerId: { in: dealerIds } } },
          select: { paidAmount: true, customer: { select: { dealerId: true } } },
        })
      : [];

    const revByDealer = new Map<string, number>();
    for (const inv of paidInvoices) {
      const did = inv.customer?.dealerId;
      if (did) revByDealer.set(did, (revByDealer.get(did) || 0) + Number(inv.paidAmount || 0));
    }

    const mapped = dealers.map((d) => ({
      id: d.id,
      name: d.companyName,
      companyName: d.companyName,
      contactName: d.contactName,
      email: d.email,
      phone: d.phone,
      address: d.address,
      admin: d.adminUser?.name || d.contactName || 'Unassigned',
      adminEmail: d.adminUser?.email || d.email,
      staff: d._count.users,
      customers: d._count.customers,
      leads: d._count.leads,
      revenue: Math.round(revByDealer.get(d.id) || 0),
      isActive: d.isActive,
      status: d.isActive ? 'ACTIVE' : 'INACTIVE',
      zone: d.address || 'Not specified',
      createdAt: d.createdAt,
    }));

    res.json({ success: true, data: mapped });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const createDealer = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const companyName = String(req.body.companyName || req.body.name || '').trim();
    const adminName = String(req.body.adminName || req.body.contactName || '').trim();
    const adminEmail = String(req.body.adminEmail || req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '0000000000').trim();
    const address = String(req.body.address || req.body.zone || 'Not specified').trim();

    if (!companyName || !adminName || !adminEmail) {
      return res.status(400).json({
        success: false,
        error: 'Company name, administrator name, and administrator email are required',
      });
    }

    const existingUser = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (existingUser) {
      return res.status(400).json({ success: false, error: 'Administrator email is already registered' });
    }

    const { password: tempPassword, hash } = await createTemporaryPassword();

    const created = await prisma.$transaction(async (tx) => {
      const dealer = await tx.dealer.create({
        data: {
          companyName,
          contactName: adminName,
          email: adminEmail,
          phone,
          address,
          isActive: true,
        },
      });

      const adminUser = await tx.user.create({
        data: {
          name: adminName,
          email: adminEmail,
          phone,
          password: hash,
          role: UserRole.DEALER_ADMIN,
          dealerId: dealer.id,
          isActive: true,
        },
        select: { id: true, name: true, email: true, role: true, dealerId: true },
      });

      const linked = await tx.dealer.update({
        where: { id: dealer.id },
        data: { adminUserId: adminUser.id },
      });

      return { dealer: linked, adminUser };
    });

    await setMustChangePassword(created.adminUser.id, true);

    res.status(201).json({
      success: true,
      data: {
        id: created.dealer.id,
        name: created.dealer.companyName,
        companyName: created.dealer.companyName,
        admin: created.adminUser.name,
        adminEmail: created.adminUser.email,
        staff: 1,
        customers: 0,
        revenue: 0,
        isActive: created.dealer.isActive,
        status: 'ACTIVE',
        zone: created.dealer.address,
      },
      temporaryPassword: tempPassword,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const updateDealer = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { companyName, isActive, address, phone } = req.body;
    const existing = await prisma.dealer.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Dealer not found' });
    }

    const updated = await prisma.dealer.update({
      where: { id },
      data: {
        ...(companyName !== undefined ? { companyName: String(companyName).trim() } : {}),
        ...(typeof isActive === 'boolean' ? { isActive } : {}),
        ...(address !== undefined ? { address: String(address).trim() } : {}),
        ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
      },
    });

    res.json({
      success: true,
      data: {
        ...updated,
        name: updated.companyName,
        status: updated.isActive ? 'ACTIVE' : 'INACTIVE',
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};


// ===================================
// CONFIG & HEALTH ENDPOINTS
// ===================================

export const getConfig = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const [company, finance, payroll, sla, petrolSetting] = await Promise.all([
      getCompanyProfile(),
      getFinanceSettings(),
      getPayrollSettings(),
      getSlaSettings(),
      prisma.systemSetting.findUnique({ where: { key: 'PETROL_RATE_PER_KM' } }),
    ]);

    const petrolRatePerKm = petrolSetting && !Number.isNaN(parseFloat(petrolSetting.value))
      ? parseFloat(petrolSetting.value)
      : 5;

    res.json({
      success: true,
      data: {
        companyName: company.name,
        address: company.address,
        whatsappEnabled: sla.whatsappEnabled,
        emailEnabled: sla.emailEnabled,
        escalation2DayEnabled: sla.escalation2DayEnabled,
        escalation4DayEnabled: sla.escalation4DayEnabled,
        petrolRatePerKm,
        company,
        finance,
        payroll,
        sla,
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const updateConfig = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const { company, finance, payroll, sla, petrolRatePerKm } = req.body;

    if (company) await saveCompanyProfile(company, userId);
    if (finance) await saveFinanceSettings(finance, userId);
    if (payroll) await savePayrollSettings(payroll, userId);
    if (sla) await saveSlaSettings(sla, userId);

    if (petrolRatePerKm !== undefined) {
      const rate = Number(petrolRatePerKm);
      if (!Number.isFinite(rate) || rate < 0) {
        return res.status(400).json({ success: false, error: 'Petrol rate per km must be a non-negative number' });
      }
      await prisma.systemSetting.upsert({
        where: { key: 'PETROL_RATE_PER_KM' },
        update: { value: String(rate), updatedBy: userId },
        create: { key: 'PETROL_RATE_PER_KM', value: String(rate), updatedBy: userId },
      });
    }

    return getConfig(req, res);
  } catch (err: any) {
    if (err instanceof HttpError) {
      return res.status(err.statusCode).json({ success: false, error: err.message });
    }
    res.status(500).json({ success: false, error: err.message });
  }
};

export const getAudit = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { search, category, limit = '100', from, to } = req.query;
    const take = Math.min(200, Math.max(10, parseInt(String(limit), 10) || 100));

    const dateFilter: any = {};
    if (from) dateFilter.gte = new Date(String(from));
    if (to) dateFilter.lte = new Date(String(to));
    const hasDateFilter = Object.keys(dateFilter).length > 0;

    const [events, escalations] = await Promise.all([
      prisma.timelineEvent.findMany({
        where: hasDateFilter ? { createdAt: dateFilter } : undefined,
        include: {
          performer: { select: { name: true, role: true } },
          customer: { select: { name: true, customerCode: true } },
          lead: { select: { name: true, leadCode: true } },
        },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      prisma.escalationLog.findMany({
        where: hasDateFilter ? { triggeredAt: dateFilter } : undefined,
        include: {
          customer: { select: { name: true, customerCode: true } },
          assignee: { select: { name: true } },
        },
        orderBy: { triggeredAt: 'desc' },
        take: 50,
      }),
    ]);

    let rows = [
      ...events.map((e) => {
        const typeUpper = String(e.eventType || '').toUpperCase();
        const status = typeUpper.includes('CANCEL') || typeUpper.includes('REJECT') || typeUpper.includes('FAIL')
          ? 'REJECTED'
          : typeUpper.includes('WARN') || typeUpper.includes('ESCALAT')
          ? 'WARNING'
          : 'COMPLETED';
        return {
          id: `EVT-${e.id.slice(0, 8)}`,
          ts: new Date(e.createdAt).toISOString(),
          actor: e.performer?.name || 'System',
          action: e.eventType,
          target: e.customer
            ? `${e.customer.customerCode} (${e.customer.name})`
            : e.lead
            ? `${e.lead.leadCode} (${e.lead.name})`
            : e.description,
          details: e.description,
          ip: 'Server',
          status,
        };
      }),
      ...escalations.map((esc) => ({
        id: `ESC-${esc.id.slice(0, 8)}`,
        ts: new Date(esc.triggeredAt).toISOString(),
        actor: 'System CRON',
        action: esc.resolved ? 'ESCALATION_RESOLVED' : `SLA_ESCALATE_L${esc.escalationLevel}`,
        target: esc.customer ? `${esc.customer.customerCode} (${esc.customer.name})` : `Task Escalation (${esc.delayDays}d)`,
        details: esc.reason,
        ip: 'Internal Job',
        status: esc.resolved ? 'COMPLETED' : esc.escalationLevel >= 2 ? 'CRITICAL' : 'WARNING',
      })),
    ].sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime());

    if (search) {
      const q = String(search).toLowerCase();
      rows = rows.filter(
        (r) =>
          r.id.toLowerCase().includes(q) ||
          r.actor.toLowerCase().includes(q) ||
          r.action.toLowerCase().includes(q) ||
          r.target.toLowerCase().includes(q) ||
          r.details.toLowerCase().includes(q)
      );
    }

    if (category && category !== 'ALL') {
      if (category === 'USER_MANAGEMENT') rows = rows.filter((r) => r.action.includes('USER') || r.action.includes('PASSWORD'));
      else if (category === 'CONFIG') rows = rows.filter((r) => r.action.includes('CONFIG') || r.action.includes('SETTING'));
      else if (category === 'DB_AUTO') rows = rows.filter((r) => r.actor.includes('CRON') || r.actor === 'System');
    }

    res.json({ success: true, data: rows.slice(0, take) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const getHealth = async (req: AuthenticatedRequest, res: Response) => {
  const start = Date.now();
  let dbStatus: 'CONNECTED' | 'DISCONNECTED' = 'DISCONNECTED';
  let dbLatencyMs: number | null = null;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'CONNECTED';
    dbLatencyMs = Date.now() - start;
  } catch {
    dbStatus = 'DISCONNECTED';
  }

  let redisStatus: 'CONNECTED' | 'DISABLED' | 'DISCONNECTED' = 'DISCONNECTED';
  if (process.env.DISABLE_REDIS === 'true' || !redis) {
    redisStatus = process.env.DISABLE_REDIS === 'true' ? 'DISABLED' : 'DISCONNECTED';
  } else {
    try {
      if (redisAvailable) {
        await redis.ping();
        redisStatus = 'CONNECTED';
      }
    } catch {
      redisStatus = 'DISCONNECTED';
    }
  }

  const s3Configured = Boolean(
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_ACCESS_KEY_ID !== 'mock' &&
    process.env.AWS_SECRET_ACCESS_KEY &&
    process.env.AWS_S3_BUCKET_NAME
  );

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const memoryPct = totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0;
  const cpuCores = os.cpus().length || 1;
  const load1m = os.loadavg()[0] || 0;
  const cpuPct = Math.min(100, Math.round((load1m / cpuCores) * 100));

  res.json({
    success: true,
    data: {
      db: dbStatus,
      dbLatencyMs,
      redis: redisStatus,
      s3: s3Configured ? 'CONFIGURED' : 'NOT_CONFIGURED',
      cpuPct,
      memoryPct,
      uptimeSeconds: Math.round(process.uptime()),
    },
  });
};

export const getDashboardStats = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - 6);
    weekStart.setHours(0, 0, 0, 0);

    const [
      activeUsers,
      recentlyLoggedIn,
      totalDealers,
      totalCustomers,
      totalDocuments,
      weekUsers,
      weekLeads,
      weekCustomers,
      invoices,
      recentEvents,
    ] = await Promise.all([
      prisma.user.count({ where: { isActive: true } }),
      prisma.user.count({ where: { isActive: true, lastLoginAt: { gte: dayAgo } } }),
      prisma.dealer.count({ where: { isActive: true } }),
      prisma.customer.count(),
      prisma.document.count(),
      prisma.user.findMany({ where: { lastLoginAt: { gte: weekStart } }, select: { lastLoginAt: true } }),
      prisma.lead.findMany({ where: { createdAt: { gte: weekStart } }, select: { createdAt: true } }),
      prisma.customer.findMany({ where: { createdAt: { gte: weekStart } }, select: { createdAt: true } }),
      prisma.invoice.findMany({
        select: { paidAmount: true, totalAmount: true, customer: { select: { dealerId: true } } },
      }),
      prisma.timelineEvent.findMany({
        take: 6,
        orderBy: { createdAt: 'desc' },
        include: {
          performer: { select: { name: true } },
          customer: { select: { customerCode: true, name: true } },
          lead: { select: { leadCode: true, name: true } },
        },
      }),
    ]);

    const activityByDay: Array<{ date: string; logins: number; leads: number; customers: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const dayKey = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      activityByDay.push({
        date: label,
        logins: weekUsers.filter((u) => u.lastLoginAt && u.lastLoginAt.toISOString().slice(0, 10) === dayKey).length,
        leads: weekLeads.filter((l) => l.createdAt.toISOString().slice(0, 10) === dayKey).length,
        customers: weekCustomers.filter((c) => c.createdAt.toISOString().slice(0, 10) === dayKey).length,
      });
    }

    let directRevenue = 0;
    let dealerRevenue = 0;
    for (const inv of invoices) {
      const val = Number(inv.paidAmount || 0);
      if (inv.customer?.dealerId) dealerRevenue += val;
      else directRevenue += val;
    }

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const memoryPct = totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0;
    const cpuCores = os.cpus().length || 1;
    const cpuPct = Math.min(100, Math.round(((os.loadavg()[0] || 0) / cpuCores) * 100));

    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - dbStart;

    res.json({
      success: true,
      data: {
        stats: {
          activeUsers,
          recentlyLoggedIn,
          totalDealers,
          totalCustomers,
          totalDocuments,
        },
        activityData: activityByDay,
        revenueBySource: [
          { name: 'Direct Sales', value: Math.round(directRevenue), color: '#0071E3' },
          { name: 'Dealer Network', value: Math.round(dealerRevenue), color: '#22C55E' },
        ].filter((r) => r.value > 0),
        systemMetrics: {
          cpuPct,
          memoryPct,
          dbLatencyMs,
        },
        recentAudit: recentEvents.map((e) => ({
          id: e.id,
          action: e.eventType,
          target: e.customer ? `${e.customer.customerCode} · ${e.customer.name}` : e.lead ? `${e.lead.leadCode} · ${e.lead.name}` : e.description,
          actor: e.performer?.name || 'System',
          time: e.createdAt,
          status: String(e.eventType).includes('CANCEL') ? 'REJECTED' : 'COMPLETED',
        })),
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

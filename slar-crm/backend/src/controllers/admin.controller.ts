import os from 'os';
import { Response } from 'express';
import { UserRole } from '@slar-crm/shared';
import { prisma, redis, redisAvailable } from '../lib/clients';
import { sendServerError } from '../utils/server-error';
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
  getOfficeLocation,
  getPayrollSettings,
  getSlaSettings,
  saveCompanyProfile,
  saveFinanceSettings,
  saveOfficeLocation,
  savePayrollSettings,
  saveSlaSettings,
} from '../services/settings.service';
import { HttpError, parsePageParams } from '../utils/access';
import { deactivateWithHandover, handOverWork } from '../services/handover.service';
import { recordAudit } from '../utils/audit';
import { indiaDate, startOfIndiaDay } from '../utils/india-time';

function cpuTimes() {
  return os.cpus().reduce(
    (sum, cpu) => {
      const t = cpu.times;
      return { busy: sum.busy + t.user + t.nice + t.sys + t.irq, total: sum.total + t.user + t.nice + t.sys + t.irq + t.idle };
    },
    { busy: 0, total: 0 },
  );
}

let lastCpu: { busy: number; total: number; at: number } | null = null;

/** Share of processor time in use since the last reading, or over a short sample when there is none recent. */
async function cpuBusyPercent(): Promise<number> {
  let before = lastCpu;
  if (!before || Date.now() - before.at > 60_000) {
    before = { ...cpuTimes(), at: Date.now() };
    await new Promise((r) => setTimeout(r, 250));
  }
  const now = { ...cpuTimes(), at: Date.now() };
  lastCpu = now;
  const total = now.total - before.total;
  return total > 0 ? Math.min(100, Math.max(0, Math.round(((now.busy - before.busy) / total) * 100))) : 0;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VALID_ROLES = new Set<string>(Object.values(UserRole));

// ===================================
// USER MANAGEMENT ENDPOINTS
// ===================================

export const getUsers = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { page, limit, skip } = parsePageParams(req.query, 200, 1000);
    const where = req.query.dealerId ? { dealerId: String(req.query.dealerId) } : {};
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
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
      prisma.user.count({ where }),
    ]);
    res.json({ success: true, data: users, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err: any) {
    sendServerError(res, err);
  }
};

export const createUser = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, phone, role, dealerId, zoneId, monthlySalary } = req.body;
    const email = req.body.email?.trim().toLowerCase(); // login looks emails up in lower case

    if (!name || !String(name).trim() || !email) {
      return res.status(400).json({ success: false, error: 'Name and email are required' });
    }
    if (!EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ success: false, error: 'Enter a valid email address' });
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
    await recordAudit(req, 'USER_CREATED', `${user.name} (${user.role}) added`, { userId: user.id });

    // The only time anyone sees this password: the admin passes it on
    const { password: _hash, ...data } = user;
    res.json({ success: true, data, message: 'User created', temporaryPassword: temporary.password });
  } catch (err: any) {
    sendServerError(res, err);
  }
};

export const updateUser = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { name, phone, role, dealerId, zoneId, isActive, monthlySalary, reassignToId } = req.body;
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, error: 'User not found' });

    const cleanName = name !== undefined ? String(name ?? '').trim() : undefined;
    if (cleanName !== undefined && !cleanName) {
      return res.status(400).json({ success: false, error: 'Name cannot be empty' });
    }
    const email = req.body.email !== undefined ? String(req.body.email ?? '').trim().toLowerCase() : undefined;
    if (email !== undefined && !EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ success: false, error: 'Enter a valid email address' });
    }
    if (email && email !== existing.email) {
      const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (taken) return res.status(409).json({ success: false, error: 'Another user already has this email' });
    }
    if (isActive === false && id === req.user?.id) {
      return res.status(400).json({ success: false, error: 'You cannot deactivate your own account' });
    }
    if (monthlySalary !== undefined && !(Number(monthlySalary) >= 0)) {
      return res.status(400).json({ success: false, error: 'Salary must be a number of 0 or more' });
    }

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

    const roleChanges = role !== undefined && role !== existing.role;
    const leaving = existing.isActive && (isActive === false || roleChanges || (dealerId !== undefined && nextDealerId !== existing.dealerId));
    const updated = await prisma.$transaction(async (tx) => {
     // Someone who leaves, or stops doing this job, hands their open work to a colleague first
     if (leaving) await handOverWork(tx, existing, reassignToId);
     return tx.user.update({
      where: { id },
      data: { 
        name: cleanName,
        email,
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
    }, { timeout: 15000 });

    const changed = ['name', 'email', 'phone', 'role', 'dealerId', 'zoneId', 'isActive', 'monthlySalary']
      .filter((k) => req.body[k] !== undefined && String(req.body[k] ?? '') !== String((existing as any)[k] ?? ''));
    if (changed.length) {
      await recordAudit(req, isActive === false ? 'USER_DEACTIVATED' : 'USER_UPDATED',
        `${updated.name}: ${changed.join(', ')} changed`, { userId: id, changed });
    }

    if (isActive === false) {
      await invalidateUserSessions(id, { isDeactivated: true });
    } else if (isActive === true && !existing.isActive) {
      await clearDeactivated(id);
    } else if ((role !== undefined && role !== existing.role) || (dealerId !== undefined && dealerId !== existing.dealerId)) {
      await invalidateUserSessions(id);
    }

    res.json({ success: true, data: updated });
  } catch (err: any) {
    sendServerError(res, err);
  }
};

export const deleteUser = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    if (id === req.user?.id) {
      return res.status(400).json({ success: false, error: 'You cannot deactivate your own account' });
    }
    const { reassignToId, reassignSalespersonId, reassignDocId, reassignInstallerId } = req.body || {};
    const chosen = reassignToId || reassignSalespersonId || reassignDocId || reassignInstallerId || null;

    // Leads, visits, customers, tasks and raw leads go to a colleague with the same role
    const { replacementId, moved } = await deactivateWithHandover(id, chosen, req.user!.id);
    await invalidateUserSessions(id, { isDeactivated: true });

    const total = Object.values(moved).reduce((a, b) => a + b, 0);
    res.json({
      success: true,
      data: { replacementId, moved },
      message: total ? 'User deactivated and their open work handed over' : 'User deactivated',
    });
  } catch (err: any) {
    sendServerError(res, err);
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
    await recordAudit(req, 'PASSWORD_RESET', `Password reset for ${user.name}`, { userId: id });

    // The only time anyone sees this password: the admin passes it on
    res.json({ success: true, message: 'Password reset', temporaryPassword: temporary.password });
  } catch (err: any) {
    sendServerError(res, err);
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
    sendServerError(res, err);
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
    sendServerError(res, err);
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

    if (existing.isActive && !updated.isActive) {
      // Its people are signed out now and cannot sign in again until the dealer is active
      const people = await prisma.user.findMany({ where: { dealerId: id }, select: { id: true } });
      await Promise.all(people.map((person) => invalidateUserSessions(person.id)));
    }
    await recordAudit(req, 'DEALER_UPDATED', `Dealer ${updated.companyName} updated${existing.isActive !== updated.isActive ? (updated.isActive ? ' and switched on' : ' and switched off') : ''}`, { dealerId: id });

    res.json({
      success: true,
      data: {
        ...updated,
        name: updated.companyName,
        status: updated.isActive ? 'ACTIVE' : 'INACTIVE',
      },
    });
  } catch (err: any) {
    sendServerError(res, err);
  }
};


// ===================================
// CONFIG & HEALTH ENDPOINTS
// ===================================

export const getConfig = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const [company, finance, payroll, sla, petrolSetting, office] = await Promise.all([
      getCompanyProfile(),
      getFinanceSettings(),
      getPayrollSettings(),
      getSlaSettings(),
      prisma.systemSetting.findUnique({ where: { key: 'PETROL_RATE_PER_KM' } }),
      getOfficeLocation(null),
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
        office,
      },
    });
  } catch (err: any) {
    sendServerError(res, err);
  }
};

export const updateConfig = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const { company, finance, payroll, sla, petrolRatePerKm, office } = req.body;

    if (company) await saveCompanyProfile(company, userId);
    if (finance) await saveFinanceSettings(finance, userId);
    if (payroll) await savePayrollSettings(payroll, userId);
    if (sla) await saveSlaSettings(sla, userId);
    if (office) await saveOfficeLocation(null, office, userId);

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

    const sections = Object.entries({ company, finance, payroll, sla, office, petrolRatePerKm })
      .filter(([, v]) => v !== undefined).map(([k]) => k);
    if (sections.length) await recordAudit(req, 'SETTINGS_CHANGED', `Settings changed: ${sections.join(', ')}`, { sections });

    return getConfig(req, res);
  } catch (err: any) {
    if (err instanceof HttpError) {
      return res.status(err.statusCode).json({ success: false, error: err.message });
    }
    sendServerError(res, err);
  }
};

export const getAudit = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { search, category, scope, from, to } = req.query;
    const { page, limit, skip } = parsePageParams(req.query, 100, 1000);
    // Two tables are merged by time, so each is read up to the end of the page asked for
    const upTo = skip + limit;

    const dateFilter: any = {};
    if (from) dateFilter.gte = new Date(String(from));
    if (to) dateFilter.lte = new Date(String(to));
    const hasDateFilter = Object.keys(dateFilter).length > 0;

    const text = (value: string) => ({ contains: value, mode: 'insensitive' as const });
    const eventAnd: any[] = hasDateFilter ? [{ createdAt: dateFilter }] : [];
    const escalationAnd: any[] = hasDateFilter ? [{ triggeredAt: dateFilter }] : [];

    let wantEscalations = true;

    const q = String(search ?? '').trim();
    if (q) {
      const id = q.replace(/^(EVT|ESC)-/i, '').toLowerCase();
      eventAnd.push({
        OR: [
          { id: { startsWith: id } },
          { eventType: text(q) },
          { eventType: text(q.replace(/\s+/g, '_')) },
          { description: text(q) },
          { performer: { name: text(q) } },
          { customer: { OR: [{ name: text(q) }, { customerCode: text(q) }] } },
          { lead: { OR: [{ name: text(q) }, { leadCode: text(q) }] } },
        ],
      });
      escalationAnd.push({
        OR: [
          { id: { startsWith: id } },
          { reason: text(q) },
          { customer: { OR: [{ name: text(q) }, { customerCode: text(q) }] } },
        ],
      });
    }

    const typeHas = (...words: string[]) => ({ OR: words.map((w) => ({ eventType: text(w) })) });
    const automatic = { performedBy: null };
    if (category === 'USER_MANAGEMENT') {
      eventAnd.push(typeHas('USER', 'PASSWORD'));
      wantEscalations = false;
    } else if (category === 'CONFIG') {
      eventAnd.push(typeHas('CONFIG', 'SETTING'));
      wantEscalations = false;
    } else if (category === 'DB_AUTO') {
      eventAnd.push(automatic);
    }
    if (scope === 'CRITICAL') {
      eventAnd.push(typeHas('CANCEL', 'REJECT', 'FAIL'));
      escalationAnd.push({ resolved: false, escalationLevel: { gte: 2 } });
    } else if (scope === 'CRON') {
      eventAnd.push(automatic);
    }
    const eventWhere = { AND: eventAnd };
    const escalationWhere = { AND: escalationAnd };

    const [events, escalations, eventCount, escalationCount] = await Promise.all([
      prisma.timelineEvent.findMany({
        where: eventWhere,
        include: {
          performer: { select: { name: true, role: true } },
          customer: { select: { name: true, customerCode: true } },
          lead: { select: { name: true, leadCode: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: upTo,
      }),
      !wantEscalations ? [] : prisma.escalationLog.findMany({
        where: escalationWhere,
        include: {
          customer: { select: { name: true, customerCode: true } },
          assignee: { select: { name: true } },
        },
        orderBy: { triggeredAt: 'desc' },
        take: upTo,
      }),
      prisma.timelineEvent.count({ where: eventWhere }),
      wantEscalations ? prisma.escalationLog.count({ where: escalationWhere }) : 0,
    ]);

    const rows = [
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
          // Recorded with the change; older lines and automatic ones have none
          ip: String((e.metadata as any)?.ip || '—'),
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

    const total = eventCount + escalationCount;
    res.json({
      success: true,
      data: rows.slice(skip, upTo),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err: any) {
    sendServerError(res, err);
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
  // Measured from the processors' busy time; the load average this used before is always 0 on Windows
  const cpuPct = await cpuBusyPercent();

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
    // The last 7 India days, today included
    const weekStart = new Date(startOfIndiaDay(now).getTime() - 6 * 24 * 60 * 60 * 1000);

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
      // Sign-ins are counted from the record of each one, so somebody who signs in daily counts every day
      prisma.timelineEvent.findMany({ where: { eventType: 'USER_LOGIN', createdAt: { gte: weekStart } }, select: { createdAt: true, performedBy: true } }),
      prisma.lead.findMany({ where: { createdAt: { gte: weekStart } }, select: { createdAt: true } }),
      prisma.customer.findMany({ where: { createdAt: { gte: weekStart } }, select: { createdAt: true } }),
      prisma.invoice.findMany({
        select: { paidAmount: true, totalAmount: true, customer: { select: { dealerId: true } } },
      }),
      prisma.timelineEvent.findMany({
        where: { eventType: { not: 'USER_LOGIN' } },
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
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const dayKey = indiaDate(d);
      const label = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' });
      // People who signed in that day, each once
      const signedIn = new Set(weekUsers.filter((e) => indiaDate(e.createdAt) === dayKey).map((e) => e.performedBy));
      activityByDay.push({
        date: label,
        logins: signedIn.size,
        leads: weekLeads.filter((l) => indiaDate(l.createdAt) === dayKey).length,
        customers: weekCustomers.filter((c) => indiaDate(c.createdAt) === dayKey).length,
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
    sendServerError(res, err);
  }
};

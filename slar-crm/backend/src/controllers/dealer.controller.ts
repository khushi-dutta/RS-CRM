import { Response } from 'express';
import { prisma } from '../lib/clients';
import { getOfficeLocation, saveOfficeLocation } from '../services/settings.service';
import { sendServerError } from '../utils/server-error';
import { AuthenticatedRequest } from '../middlewares/auth';
import { UserRole } from '@slar-crm/shared';
import { createTemporaryPassword } from '../utils/temporary-password';
import { clearDeactivated, invalidateUserSessions, setMustChangePassword } from '../services/user-security.service';
import { deactivateWithHandover, handOverWork } from '../services/handover.service';
import { recordAudit } from '../utils/audit';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?\d{10,13}$/;

export const getDashboard = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerId = req.user?.dealerId;
    if (!dealerId) return res.status(403).json({ success: false, error: 'Not a dealer' });

    const customerCount = await prisma.customer.count({ where: { dealerId } });
    const leadCount = await prisma.lead.count({ where: { dealerId } });
    const teamCount = await prisma.user.count({ where: { dealerId, isActive: true } });

    // Revenue is the money received, part payments included, the same figure the admin sees for this dealer
    const [invoices, stageGroups] = await Promise.all([
      prisma.invoice.aggregate({
        where: { customer: { dealerId } },
        _sum: { paidAmount: true },
      }),
      prisma.lead.groupBy({
        by: ['status'],
        where: { dealerId },
        _count: { _all: true },
      }),
    ]);

    const countOf = new Map(stageGroups.map((g) => [g.status, g._count._all]));
    const pipeline = [
      { stage: 'New', leads: countOf.get('NEW') || 0 },
      { stage: 'Follow-up', leads: countOf.get('FOLLOW_UP') || 0 },
      { stage: 'Visit Scheduled', leads: countOf.get('VISIT_SCHEDULED') || 0 },
      { stage: 'Proposals', leads: countOf.get('PROPOSAL_SENT') || 0 },
      { stage: 'Negotiation', leads: countOf.get('NEGOTIATION') || 0 },
      { stage: 'Won', leads: countOf.get('WON') || 0 },
    ];

    const openLeads = ['NEW', 'FOLLOW_UP', 'VISIT_SCHEDULED', 'PROPOSAL_SENT', 'NEGOTIATION']
      .reduce((sum, stage) => sum + (countOf.get(stage as any) || 0), 0);

    res.json({
      success: true,
      data: {
        customerCount,
        leadCount,
        openLeads,
        teamCount,
        // General staff see the pipeline, not the company's income
        ...(req.user?.role === UserRole.DEALER_ADMIN && { revenue: invoices._sum.paidAmount || 0 }),
        pipeline,
      },
    });
  } catch (error: any) {
    sendServerError(res, error);
  }
};

export const getTeam = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerId = req.user?.dealerId;
    if (!dealerId) return res.status(403).json({ success: false, error: 'Not a dealer' });

    const team = await prisma.user.findMany({
      where: { dealerId, isActive: true },
      select: { id: true, name: true, email: true, phone: true, role: true, zoneId: true, createdAt: true },
    });

    res.json({ success: true, data: team });
  } catch (error: any) {
    sendServerError(res, error);
  }
};

export const createTeamMember = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerId = req.user?.dealerId;
    if (!dealerId) return res.status(403).json({ success: false, error: 'Not a dealer' });

    const { name, phone, role, zoneId } = req.body;
    const email = req.body.email?.trim().toLowerCase(); // login looks emails up in lower case

    // DEALER_ADMIN cannot spawn other DEALER_ADMINs
    const allowedRoles = [
      'CALLING_STAFF', 'SALESPERSON', 'DOCUMENTATION', 
      'INSTALLATION', 'WAREHOUSE', 'ACCOUNTANT', 'DEALER_STAFF'
    ];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({ success: false, error: 'Invalid role for dealer team' });
    }

    const cleanName = String(name ?? '').trim();
    if (!cleanName) return res.status(400).json({ success: false, error: 'Name is required' });
    if (!email || !EMAIL_PATTERN.test(email)) return res.status(400).json({ success: false, error: 'Enter a valid email address' });

    const cleanZoneId = zoneId ? String(zoneId).trim() : null;
    if (cleanZoneId) {
      const zone = await prisma.zone.findUnique({ where: { id: cleanZoneId }, select: { id: true } });
      if (!zone) return res.status(400).json({ success: false, error: 'Invalid zone' });
    }

    const temporary = await createTemporaryPassword();

    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) {
      // Somebody this company removed earlier comes back with a fresh password
      if (exists.dealerId !== dealerId || exists.isActive) {
        return res.status(409).json({ success: false, error: 'Another user already has this email' });
      }
      const back = await prisma.user.update({
        where: { id: exists.id },
        data: { name: cleanName, phone, password: temporary.hash, role: role as UserRole, zoneId: cleanZoneId, isActive: true },
      });
      await clearDeactivated(back.id);
      await setMustChangePassword(back.id, true);
      await recordAudit(req, 'USER_REACTIVATED', `${back.name} (${back.role}) added back to the team`, { userId: back.id });
      const { password: _old, ...restored } = back;
      return res.status(200).json({ success: true, data: restored, reactivated: true, temporaryPassword: temporary.password });
    }

    const user = await prisma.user.create({
      data: {
        name: cleanName,
        email,
        phone,
        password: temporary.hash,
        role: role as UserRole,
        dealerId,
        zoneId: cleanZoneId,
      },
    });

    await setMustChangePassword(user.id, true);

    await recordAudit(req, 'USER_CREATED', `${user.name} (${user.role}) added to the team`, { userId: user.id });

    // The only time anyone sees this password: the dealer admin passes it on
    const { password: _hash, ...data } = user;
    res.status(201).json({ success: true, data, temporaryPassword: temporary.password });
  } catch (error: any) {
    sendServerError(res, error);
  }
};

export const updateTeamMember = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerId = req.user?.dealerId;
    const { id } = req.params;
    if (!dealerId) return res.status(403).json({ success: false, error: 'Not a dealer' });

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing || existing.dealerId !== dealerId) {
      return res.status(404).json({ success: false, error: 'User not found in your team' });
    }

    const { phone, role, zoneId, reassignToId } = req.body;
    const name = req.body.name !== undefined ? String(req.body.name ?? '').trim() : undefined;
    if (name !== undefined && !name) return res.status(400).json({ success: false, error: 'Name cannot be empty' });
    const email = req.body.email !== undefined ? String(req.body.email ?? '').trim().toLowerCase() : undefined;
    if (email !== undefined && !EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ success: false, error: 'Enter a valid email address' });
    }
    if (email && email !== existing.email) {
      const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (taken) return res.status(409).json({ success: false, error: 'Another user already has this email' });
    }
    if (existing.role === 'DEALER_ADMIN' && role && role !== 'DEALER_ADMIN') {
      return res.status(403).json({ success: false, error: 'The dealer admin keeps their role' });
    }

    // Prevent escalating role
    const allowedRoles = [
      'CALLING_STAFF', 'SALESPERSON', 'DOCUMENTATION', 
      'INSTALLATION', 'WAREHOUSE', 'ACCOUNTANT', 'DEALER_STAFF'
    ];
    if (role && role !== existing.role && !allowedRoles.includes(role)) {
      return res.status(400).json({ success: false, error: 'Invalid role assignment' });
    }

    const cleanZoneId = zoneId !== undefined ? (zoneId ? String(zoneId).trim() : null) : undefined;
    if (cleanZoneId) {
      const zone = await prisma.zone.findUnique({ where: { id: cleanZoneId }, select: { id: true } });
      if (!zone) return res.status(400).json({ success: false, error: 'Invalid zone' });
    }

    const updated = await prisma.$transaction(async (tx) => {
     if (role && role !== existing.role && existing.isActive) await handOverWork(tx, existing, reassignToId);
     return tx.user.update({
      where: { id },
      data: { name, email, phone, role: role as UserRole, ...(cleanZoneId !== undefined && { zoneId: cleanZoneId }) },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        dealerId: true,
        zoneId: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
     });
    }, { timeout: 15000 });
    await recordAudit(req, 'USER_UPDATED', `${updated.name} updated`, { userId: id });

    if (role && role !== existing.role) {
      await invalidateUserSessions(id);
    }

    res.json({ success: true, data: updated });
  } catch (error: any) {
    sendServerError(res, error);
  }
};

export const resetTeamMemberPassword = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerId = req.user?.dealerId;
    const { id } = req.params;
    if (!dealerId) return res.status(403).json({ success: false, error: 'Not a dealer' });

    const existing = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, dealerId: true, isActive: true } });
    if (!existing || existing.dealerId !== dealerId || !existing.isActive) {
      return res.status(404).json({ success: false, error: 'User not found in your team' });
    }
    if (id === req.user!.id) {
      return res.status(400).json({ success: false, error: 'Change your own password from your profile menu' });
    }

    const temporary = await createTemporaryPassword();
    await prisma.user.update({ where: { id }, data: { password: temporary.hash } });
    await invalidateUserSessions(id, { mustChangePassword: true });
    await recordAudit(req, 'PASSWORD_RESET', `Password reset for ${existing.name}`, { userId: id });

    // The only time anyone sees this password: the dealer admin passes it on
    res.json({ success: true, message: 'Password reset', temporaryPassword: temporary.password });
  } catch (error: any) {
    sendServerError(res, error);
  }
};

export const deactivateTeamMember = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerId = req.user?.dealerId;
    const { id } = req.params;
    if (!dealerId) return res.status(403).json({ success: false, error: 'Not a dealer' });

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing || existing.dealerId !== dealerId) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    if (existing.role === 'DEALER_ADMIN') {
      return res.status(403).json({ success: false, error: 'Cannot deactivate prime dealer admin' });
    }

    // Their open leads, visits, customers and tasks go to a colleague with the same role
    const result = await deactivateWithHandover(id, req.body?.reassignToId, req.user!.id);
    await invalidateUserSessions(id, { isDeactivated: true });

    res.json({ success: true, data: { message: 'User deactivated', ...result } });
  } catch (error: any) {
    sendServerError(res, error);
  }
};

export const getSettings = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerId = req.user?.dealerId;
    if (!dealerId) return res.status(403).json({ success: false, error: 'Not a dealer' });

    const dealer = await prisma.dealer.findUnique({
      where: { id: dealerId },
      select: { id: true, companyName: true, contactName: true, email: true, phone: true, address: true, isActive: true },
    });

    res.json({ success: true, data: { ...dealer, office: await getOfficeLocation(dealerId) } });
  } catch (error: any) {
    sendServerError(res, error);
  }
};

export const updateSettings = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerId = req.user?.dealerId;
    if (!dealerId) return res.status(403).json({ success: false, error: 'Not a dealer' });

    // Only the main company switches a dealer on or off, so isActive is not read here
    const { office } = req.body;
    const read = (key: string) => (req.body[key] === undefined ? undefined : String(req.body[key] ?? '').trim());
    const [companyName, contactName, email, phone, address] = ['companyName', 'contactName', 'email', 'phone', 'address'].map(read);
    if (companyName === '') return res.status(400).json({ success: false, error: 'Company name is required' });
    if (email !== undefined && !EMAIL_PATTERN.test(email)) return res.status(400).json({ success: false, error: 'Enter a valid email address' });
    if (phone !== undefined && !PHONE_PATTERN.test(phone.replace(/[\s-]/g, ''))) {
      return res.status(400).json({ success: false, error: 'Enter a valid phone number' });
    }
    if (office) await saveOfficeLocation(dealerId, office, req.user!.id);

    const updated = await prisma.dealer.update({
      where: { id: dealerId },
      data: { companyName, contactName, email, phone, address },
    });
    await recordAudit(req, 'SETTINGS_CHANGED', `Company details of ${updated.companyName} changed`, { dealerId });

    res.json({ success: true, data: updated });
  } catch (error: any) {
    sendServerError(res, error);
  }
};

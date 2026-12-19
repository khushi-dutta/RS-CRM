import { Prisma } from '@prisma/client';
import { prisma } from '../lib/clients';
import { HttpError } from '../utils/access';

type Tx = Prisma.TransactionClient;

interface Leaver {
  id: string;
  name: string;
  role: string;
  dealerId: string | null;
  zoneId: string | null;
}

/** Which customer field holds a person of each role. */
const CUSTOMER_FIELD: Record<string, 'assignedSalesperson' | 'assignedDocumentation' | 'assignedInstallation' | 'assignedAccountant'> = {
  SALESPERSON: 'assignedSalesperson',
  DOCUMENTATION: 'assignedDocumentation',
  INSTALLATION: 'assignedInstallation',
  ACCOUNTANT: 'assignedAccountant',
};

const OPEN_TASK = { notIn: ['COMPLETED', 'CANCELLED'] as any[] };
const OPEN_LEAD = { notIn: ['WON', 'LOST'] as any[] };

/** The colleague with the same role, in the same company, who has the least open work. Same zone first. */
async function pickReplacement(tx: Tx, leaver: Leaver): Promise<string | null> {
  const people = await tx.user.findMany({
    where: { id: { not: leaver.id }, role: leaver.role as any, dealerId: leaver.dealerId, isActive: true },
    select: {
      id: true,
      zoneId: true,
      _count: { select: { salesLeads: { where: { status: OPEN_LEAD } }, tasksAssigned: { where: { status: OPEN_TASK } } } },
    },
    orderBy: { id: 'asc' },
  });
  const load = (p: (typeof people)[number]) => p._count.salesLeads + p._count.tasksAssigned;
  const sameZone = people.filter((p) => leaver.zoneId && p.zoneId === leaver.zoneId);
  const pool = sameZone.length ? sameZone : people;
  return pool.sort((a, b) => load(a) - load(b))[0]?.id ?? null;
}

/**
 * Moves a person's open work to a colleague before they are deactivated or change role:
 * leads, scheduled visits, open customers, open tasks and raw leads. Work that may stay unassigned
 * goes back to the pool when there is nobody to take it; leads, visits and a salesperson's customers
 * must have somebody, so the change is refused then.
 */
export async function handOverWork(tx: Tx, leaver: Leaver, chosenId?: string | null) {
  let replacementId: string | null = null;
  if (chosenId) {
    const chosen = await tx.user.findUnique({ where: { id: String(chosenId) }, select: { id: true, role: true, dealerId: true, isActive: true } });
    if (!chosen || chosen.id === leaver.id || !chosen.isActive || chosen.role !== leaver.role || chosen.dealerId !== leaver.dealerId) {
      throw new HttpError(400, 'INVALID_REPLACEMENT', 'Choose an active colleague with the same role in the same company to take over the work');
    }
    replacementId = chosen.id;
  } else {
    replacementId = await pickReplacement(tx, leaver);
  }

  const customerField = CUSTOMER_FIELD[leaver.role];
  const [leads, visits, salesCustomers] = await Promise.all([
    tx.lead.count({ where: { assignedSalesperson: leaver.id, status: OPEN_LEAD } }),
    tx.visit.count({ where: { assignedTo: leaver.id, status: 'SCHEDULED' } }),
    tx.customer.count({ where: { assignedSalesperson: leaver.id, status: { not: 'COMPLETED' } } }),
  ]);
  if (!replacementId && leads + visits + salesCustomers > 0) {
    const parts = [
      leads && `${leads} open lead${leads === 1 ? '' : 's'}`,
      visits && `${visits} scheduled visit${visits === 1 ? '' : 's'}`,
      salesCustomers && `${salesCustomers} open customer${salesCustomers === 1 ? '' : 's'}`,
    ].filter(Boolean).join(', ');
    throw new HttpError(409, 'HANDOVER_NEEDED',
      `${leaver.name} still has ${parts}. Add another active ${leaver.role.toLowerCase().replace(/_/g, ' ')} in the same company to take them over first.`);
  }

  const moved = { leads: 0, visits: 0, customers: 0, tasks: 0, rawLeads: 0 };
  if (replacementId) {
    moved.leads = (await tx.lead.updateMany({ where: { assignedSalesperson: leaver.id, status: OPEN_LEAD }, data: { assignedSalesperson: replacementId } })).count;
    moved.visits = (await tx.visit.updateMany({ where: { assignedTo: leaver.id, status: 'SCHEDULED' }, data: { assignedTo: replacementId } })).count;
  }
  if (customerField) {
    if (customerField === 'assignedSalesperson') {
      if (replacementId) {
        moved.customers = (await tx.customer.updateMany({ where: { assignedSalesperson: leaver.id, status: { not: 'COMPLETED' } }, data: { assignedSalesperson: replacementId } })).count;
      }
    } else {
      moved.customers = (await tx.customer.updateMany({
        where: { [customerField]: leaver.id, status: { not: 'COMPLETED' } },
        data: { [customerField]: replacementId },
      })).count;
    }
  }
  moved.tasks = (await tx.task.updateMany({ where: { assignedTo: leaver.id, status: OPEN_TASK }, data: { assignedTo: replacementId } })).count;
  moved.rawLeads = (await tx.rawLead.updateMany({ where: { assignedTo: leaver.id, status: { not: 'CONVERTED' } }, data: { assignedTo: replacementId } })).count;
  await tx.lead.updateMany({ where: { assignedCallingStaff: leaver.id, status: OPEN_LEAD }, data: { assignedCallingStaff: replacementId } });

  // The people who reported to them now report to their manager
  const own = await tx.teamHierarchy.findUnique({ where: { userId: leaver.id } });
  if (own) {
    const below = await tx.teamHierarchy.findMany({ where: { userId: { not: leaver.id }, path: { contains: `/${leaver.id}/` } } });
    for (const row of below) {
      const path = row.path.replace(`/${leaver.id}/`, '/');
      await tx.teamHierarchy.update({
        where: { id: row.id },
        data: {
          path,
          level: Math.max(0, path.split('/').filter(Boolean).length - 1),
          ...(row.supervisorId === leaver.id ? { supervisorId: own.supervisorId } : {}),
        },
      });
    }
    await tx.teamHierarchy.update({ where: { id: own.id }, data: { isActive: false } });
  }

  const total = moved.leads + moved.visits + moved.customers + moved.tasks + moved.rawLeads;
  if (replacementId && total > 0) {
    await tx.notification.create({
      data: {
        userId: replacementId,
        type: 'WORK_REASSIGNED',
        title: 'Work Handed Over to You',
        message: `You now have ${leaver.name}'s open work: ${moved.leads} leads, ${moved.visits} visits, ${moved.customers} customers, ${moved.tasks} tasks and ${moved.rawLeads} raw leads.`,
      },
    });
  }
  return { replacementId, moved };
}

/** Hands over the work and records it, in one transaction. */
export async function deactivateWithHandover(userId: string, chosenId: string | null | undefined, performedBy: string) {
  return prisma.$transaction(async (tx) => {
    const leaver = await tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true, dealerId: true, zoneId: true } });
    if (!leaver) throw new HttpError(404, 'NOT_FOUND', 'User not found');
    const result = await handOverWork(tx, leaver, chosenId);
    await tx.user.update({ where: { id: userId }, data: { isActive: false } });
    await tx.timelineEvent.create({
      data: {
        eventType: 'USER_DEACTIVATED',
        description: `${leaver.name} (${leaver.role}) deactivated`,
        performedBy,
        metadata: { userId, ...result },
      },
    });
    return result;
  }, { timeout: 15000 });
}

/** What the project head sees: every customer's stage, who is late, how the team does and the money. */
import { JwtPayload } from '@slar-crm/shared';
import { prisma } from '../lib/clients';
import { HttpError, customerScope, findCustomerForUser, leadScope } from '../utils/access';
import { STAGE_EVENTS, Stage, stageOf, stageSince } from './fulfilment.service';
import { DEFAULT_SLA_SETTINGS, getSlaSettings, StageSlaLimit } from './settings.service';

const DAY = 24 * 60 * 60 * 1000;
const daysBetween = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / DAY);

const flagOf = (days: number, limit: StageSlaLimit = { warningDays: 2, criticalDays: 4 }) =>
  days > limit.criticalDays ? 'RED' : days > limit.warningDays ? 'AMBER' : 'GREEN';
const LEVELS = { CRITICAL: 2, WARNING: 1 };

// ─── Board ────────────────────────────────────────────────────────────────────

const person = { select: { id: true, name: true, phone: true } };

export async function getBoard(user: JwtPayload) {
  const [slaSettings, customers, cancelledSettings] = await Promise.all([
    getSlaSettings().catch(() => DEFAULT_SLA_SETTINGS),
    prisma.customer.findMany({
      where: customerScope(user),
      select: {
        id: true, name: true, customerCode: true, phone: true, city: true, status: true, createdAt: true, dealerId: true,
        dealer: { select: { companyName: true } },
        documentationUser: person,
        installationUser: person,
        accountantUser: person,
        docChecklist: { select: { completedAt: true } },
        siteSurveys: { select: { bomGenerated: true, completedAt: true } },
        bomItems: { select: { status: true } },
        dispatches: { select: { dispatchedAt: true } },
        invoices: { select: { totalAmount: true, dueAmount: true } },
        timelineEvents: { where: { eventType: { in: STAGE_EVENTS } }, select: { eventType: true, createdAt: true } },
      },
    }),
    prisma.systemSetting.findMany({
      where: { key: { startsWith: 'CANCELLED_CUSTOMER_' } },
      select: { key: true },
    }),
  ]);
  const cancelledIds = new Set(cancelledSettings.map((s) => s.key.replace('CANCELLED_CUSTOMER_', '')));

  const now = new Date();
  return customers
    .filter((c) => !cancelledIds.has(c.id))
    .map((c) => {
      const stage = stageOf(c);
      const since = stageSince(stage, c);
      // A completed customer is not waiting for anything, so it cannot be late
      const daysInStage = stage === 'COMPLETED' ? 0 : daysBetween(since, now);
      const limit = stage === 'COMPLETED' ? { warningDays: 9999, criticalDays: 9999 } : slaSettings.stageLimits[stage];
      // The person who has to act. Parts are the job of the whole warehouse, not of one person
      const assignees: Partial<Record<Stage, typeof c.documentationUser>> = {
        DOCUMENTS: c.documentationUser, SURVEY: c.installationUser, INSTALLATION: c.installationUser, PAYMENT: c.accountantUser,
      };
      return {
        id: c.id, name: c.name, customerCode: c.customerCode, phone: c.phone, city: c.city,
        dealerId: c.dealerId,
        dealer: user.dealerId ? null : c.dealer?.companyName ?? null, // a dealer knows who they are
        stage, since, daysInStage,
        delayFlag: flagOf(daysInStage, limit),
        assignee: assignees[stage] ?? null,
        value: c.invoices.reduce((sum, i) => sum + i.totalAmount, 0),
        due: c.invoices.reduce((sum, i) => sum + i.dueAmount, 0),
      };
    })
    .sort((a, b) => a.since.getTime() - b.since.getTime()); // the longest wait first
}

// ─── Escalations ──────────────────────────────────────────────────────────────

/**
 * Customers that are late in their stage, and tasks that were escalated because they are overdue.
 * A resolved customer stays off the list until they move to another stage or the delay becomes critical.
 */
export async function getOpenEscalations(user: JwtPayload) {
  const late = (await getBoard(user)).filter((c) => c.delayFlag !== 'GREEN');
  const ids = late.map((c) => c.id);

  const [resolved, lastEvents, taskLogs] = await Promise.all([
    prisma.escalationLog.findMany({
      where: { customerId: { in: ids }, taskId: null, status: 'RESOLVED' },
      select: { customerId: true, taskType: true, escalationLevel: true, resolvedAt: true },
    }),
    prisma.timelineEvent.groupBy({ by: ['customerId'], where: { customerId: { in: ids } }, _max: { createdAt: true } }),
    prisma.escalationLog.findMany({
      where: {
        taskId: { not: null },
        resolved: false,
        status: { not: 'RESOLVED' },
        task: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        ...(user.dealerId ? { assignee: { dealerId: user.dealerId } } : {}),
      },
      include: { task: { select: { title: true, dueDate: true } }, assignee: person },
      orderBy: { triggeredAt: 'desc' },
      distinct: ['taskId'], // an overdue task is escalated again every day
    }),
  ]);
  const lastEventOf = new Map(lastEvents.map((e) => [e.customerId, e._max.createdAt]));

  const customers = late
    .map((c) => ({
      id: c.id,
      kind: 'CUSTOMER' as const,
      customer: { id: c.id, name: c.name, customerCode: c.customerCode, dealerId: c.dealerId },
      task: null as string | null,
      stage: c.stage as Stage | null,
      since: c.since,
      assignee: c.assignee,
      delayDays: c.daysInStage,
      severity: c.delayFlag === 'RED' ? ('CRITICAL' as const) : ('WARNING' as const),
      lastEventAt: lastEventOf.get(c.id) ?? null,
    }))
    .filter((e) => !resolved.some((r) =>
      r.customerId === e.id && r.taskType === e.stage && r.resolvedAt && r.resolvedAt >= e.since && r.escalationLevel >= LEVELS[e.severity]));

  const now = new Date();
  const tasks = taskLogs.map((log) => {
    const delayDays = log.task?.dueDate ? Math.max(0, daysBetween(log.task.dueDate, now)) : 0;
    return {
      id: log.id,
      kind: 'TASK' as const,
      customer: null,
      task: log.task?.title ?? null,
      stage: null,
      since: log.triggeredAt,
      assignee: log.assignee,
      delayDays,
      severity: flagOf(delayDays) === 'RED' ? ('CRITICAL' as const) : ('WARNING' as const),
      lastEventAt: log.triggeredAt as Date | null,
    };
  });

  return [...customers, ...tasks].sort((a, b) => b.delayDays - a.delayDays);
}

function requiredNote(value: any): string {
  const note = typeof value === 'string' ? value.trim() : '';
  if (!note) throw new HttpError(400, 'NOTE_REQUIRED', 'Write a note first');
  if (note.length > 1000) throw new HttpError(400, 'NOTE_TOO_LONG', 'A note can have up to 1000 characters');
  return note;
}

export async function addCustomerNote(user: JwtPayload, customerId: string, body: any) {
  const note = requiredNote(body?.note);
  await findCustomerForUser(user, customerId);
  return prisma.timelineEvent.create({
    data: { customerId, eventType: 'NOTE_ADDED', description: note, performedBy: user.id },
  });
}

export async function resolveCustomerEscalation(user: JwtPayload, customerId: string, body: any) {
  const note = requiredNote(body?.note);
  await findCustomerForUser(user, customerId);
  const escalation = (await getOpenEscalations(user)).find((e) => e.kind === 'CUSTOMER' && e.id === customerId);
  if (!escalation) throw new HttpError(409, 'NOT_ESCALATED', 'This customer has no open escalation');

  const [log] = await prisma.$transaction([
    prisma.escalationLog.create({
      data: {
        customerId,
        taskType: escalation.stage,
        delayDays: escalation.delayDays,
        escalationLevel: LEVELS[escalation.severity],
        reason: 'STAGE_DELAYED',
        // The log needs a person, also when nobody is assigned to the stage
        fromUserId: escalation.assignee?.id ?? user.id,
        toUserId: user.id,
        resolved: true,
        status: 'RESOLVED',
        resolvedAt: new Date(),
      },
    }),
    prisma.timelineEvent.create({
      data: { customerId, eventType: 'ESCALATION_RESOLVED', description: note, performedBy: user.id },
    }),
  ]);
  return log;
}

// ─── Team ─────────────────────────────────────────────────────────────────────

const average = (days: number[]) =>
  days.length ? Math.round((days.reduce((sum, d) => sum + d, 0) / days.length) * 10) / 10 : null;

/**
 * Sales: open leads, deals closed, and leads with a visit that nobody did.
 * Documentation and installation: customers waiting for them, customers they finished, and late ones.
 */
export async function getTeamStats(user: JwtPayload) {
  const customersOfDealer = { some: { dealerId: user.dealerId } };
  const [people, board, customers, leads] = await Promise.all([
    prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ['SALESPERSON', 'DOCUMENTATION', 'INSTALLATION'] },
        // People of the main company can work for a dealer's customers too
        ...(user.dealerId
          ? { OR: [{ dealerId: user.dealerId }, { salesCustomers: customersOfDealer }, { docCustomers: customersOfDealer }, { instCustomers: customersOfDealer }] }
          : {}),
      },
      select: { id: true, name: true, role: true, phone: true },
      orderBy: { name: 'asc' },
    }),
    getBoard(user),
    prisma.customer.findMany({
      where: customerScope(user),
      select: {
        status: true, createdAt: true, leadId: true,
        assignedSalesperson: true, assignedDocumentation: true, assignedInstallation: true,
        docChecklist: { select: { completedAt: true } },
        dispatches: { select: { dispatchedAt: true } },
        timelineEvents: { where: { eventType: 'INSTALLATION_COMPLETED' }, select: { createdAt: true } },
      },
    }),
    prisma.lead.findMany({
      where: leadScope(user),
      select: {
        id: true, name: true, leadCode: true, status: true, createdAt: true, assignedSalesperson: true,
        visits: { where: { visitType: 'SALES_VISIT', status: 'SCHEDULED', scheduledEndAt: { lt: new Date() } }, select: { id: true }, take: 1 },
      },
    }),
  ]);
  const leadCreatedAt = new Map(leads.map((l) => [l.id, l.createdAt]));
  const took = (from: Date | null | undefined, to: Date | null | undefined) => (from && to && to >= from ? [(to.getTime() - from.getTime()) / DAY] : []);

  return people.map((p) => {
    if (p.role === 'SALESPERSON') {
      const deals = customers.filter((c) => c.assignedSalesperson === p.id);
      const open = leads.filter((l) => l.assignedSalesperson === p.id && l.status !== 'WON' && l.status !== 'LOST');
      return {
        ...p,
        activeCount: open.length,
        completedCount: deals.length,
        avgDays: average(deals.flatMap((c) => took(c.leadId ? leadCreatedAt.get(c.leadId) : null, c.createdAt))),
        overdueCount: open.filter((l) => l.visits.length).length,
        work: open.map((l) => ({ id: l.id, name: l.name, code: l.leadCode, step: l.status, since: l.createdAt, late: l.visits.length > 0 })),
      };
    }

    const isDocs = p.role === 'DOCUMENTATION';
    const stages: Stage[] = isDocs ? ['DOCUMENTS'] : ['SURVEY', 'INSTALLATION'];
    const open = board.filter((c) => c.assignee?.id === p.id && stages.includes(c.stage));
    const done = customers.filter((c) =>
      isDocs ? c.assignedDocumentation === p.id && c.docChecklist?.completedAt : c.assignedInstallation === p.id && c.status !== 'ACTIVE');
    return {
      ...p,
      activeCount: open.length,
      completedCount: done.length,
      avgDays: average(done.flatMap((c) => {
        if (isDocs) return took(c.createdAt, c.docChecklist?.completedAt);
        const dispatched = c.dispatches.flatMap((d) => d.dispatchedAt ?? []).sort((a, b) => b.getTime() - a.getTime())[0];
        return took(dispatched, c.timelineEvents[0]?.createdAt);
      })),
      overdueCount: open.filter((c) => c.delayFlag === 'RED').length,
      work: open.map((c) => ({ id: c.id, name: c.name, code: c.customerCode, step: c.stage, since: c.since, late: c.delayFlag === 'RED' })),
    };
  });
}

// ─── Money ────────────────────────────────────────────────────────────────────

export async function getRevenue(user: JwtPayload) {
  const [proposals, invoices] = await Promise.all([
    // One proposal for each open lead, the newest, so that alternatives are not added up
    prisma.solarProposal.findMany({
      where: {
        isActive: true,
        status: { in: ['DRAFT', 'SENT', 'ACCEPTED'] },
        lead: { ...leadScope(user), status: { notIn: ['WON', 'LOST'] } },
      },
      orderBy: { createdAt: 'desc' },
      distinct: ['leadId'],
      select: { netCost: true },
    }),
    prisma.invoice.aggregate({ where: { customer: customerScope(user) }, _sum: { totalAmount: true, paidAmount: true } }),
  ]);
  return {
    proposed: proposals.reduce((sum, p) => sum + p.netCost, 0),
    invoiced: invoices._sum.totalAmount ?? 0,
    collected: invoices._sum.paidAmount ?? 0,
  };
}

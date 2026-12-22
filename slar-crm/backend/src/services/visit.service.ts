import { Prisma } from '@prisma/client';
import { NotificationType } from '@slar-crm/shared';
import { sendNotification } from './notification.service';
import { startOfIndiaDay } from '../utils/india-time';

type VisitRow = { id: string; leadId: string | null; customerId: string | null; assignedTo: string; scheduledAt: Date };

/** A day and time the way people in India read it. */
export const visitTime = (at: Date) =>
  at.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

/** Saves a notification. The work it is about is already stored, so a failure here must not undo or hide that. */
export async function notifySafely(input: Omit<Parameters<typeof sendNotification>[0], 'channels'>) {
  try {
    await sendNotification({ ...input, channels: ['IN_APP'] });
  } catch (err) {
    console.error('[Notification] could not be saved:', err);
  }
}

/** Tells the person who goes on a visit about it, unless they made the change themselves. */
export async function notifyVisitor(visit: VisitRow, actorId: string, title: string, message: string) {
  if (visit.assignedTo === actorId) return;
  await notifySafely({
    userId: visit.assignedTo,
    type: NotificationType.VISIT_SCHEDULED,
    title,
    message,
    entityType: visit.customerId ? 'CUSTOMER' : 'LEAD',
    entityId: (visit.customerId ?? visit.leadId)!,
  });
}

/**
 * Cancels the booked visits of a lead that was won or lost.
 * One that was due earlier today stays open: the salesperson may be there now, and can still finish it.
 */
export async function cancelBookedLeadVisits(
  tx: Prisma.TransactionClient, leadId: string, performedBy: string, reason: string, now = new Date(),
): Promise<VisitRow[]> {
  const booked = await tx.visit.findMany({
    where: {
      leadId,
      status: 'SCHEDULED',
      OR: [{ scheduledAt: { gt: now } }, { scheduledAt: { lt: startOfIndiaDay(now) } }],
    },
    select: { id: true, leadId: true, customerId: true, assignedTo: true, scheduledAt: true },
  });
  if (!booked.length) return [];

  await tx.visit.updateMany({
    where: { id: { in: booked.map((v) => v.id) }, status: 'SCHEDULED' },
    data: { status: 'CANCELLED' },
  });
  await tx.timelineEvent.createMany({
    data: booked.map((v) => ({
      leadId,
      eventType: 'VISIT_CANCELLED',
      description: `Visit on ${visitTime(v.scheduledAt)} cancelled: ${reason}`,
      performedBy,
    })),
  });
  return booked;
}

export async function notifyCancelledVisits(visits: VisitRow[], actorId: string, name: string, reason: string) {
  for (const visit of visits) {
    await notifyVisitor(visit, actorId, 'Visit cancelled', `The visit to ${name} on ${visitTime(visit.scheduledAt)} was cancelled: ${reason}`);
  }
}

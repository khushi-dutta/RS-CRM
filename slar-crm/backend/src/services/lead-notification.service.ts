import { NotificationType } from '@slar-crm/shared';
import { notifySafely } from './visit.service';

/** Tells a salesperson about their new leads, in one notification however many there are. */
export async function notifyLeadAssigned(
  salespersonId: string, actorId: string, leads: { id: string; name: string; leadCode: string }[],
) {
  if (!leads.length || salespersonId === actorId) return;
  const [first] = leads;
  await notifySafely({
    userId: salespersonId,
    type: NotificationType.NEW_LEAD_ASSIGNED,
    title: leads.length === 1 ? 'New lead for you' : `${leads.length} new leads for you`,
    message: leads.length === 1
      ? `${first.name} (${first.leadCode}) is assigned to you`
      : `${first.name} and ${leads.length - 1} more are assigned to you`,
    entityType: 'LEAD',
    entityId: first.id,
  });
}

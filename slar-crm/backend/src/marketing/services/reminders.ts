import { MarketingReminderKind, Prisma } from '@prisma/client';
import type { UserRole } from '@slar-crm/shared';
import { z } from 'zod';
import { failure } from '../utils/errors';
import { date, pageNumber, scopeKey, uuid, validateFields } from '../validation/common';
import { Context, resolveAccess } from './access';
import { recordSchedule } from './audit';
import { toInstant } from './business-time';
import { iso, today } from './calendar';
import { findEvent } from './events';
import { occurrenceOn } from './occurrences';

const fields = z.object({ eventId: uuid, occurrenceOn: date, kind: z.nativeEnum(MarketingReminderKind), daysBefore: z.number().int().min(0).max(90) }).strict();
export const reminderQuery = z.object({ scopeId: scopeKey, page: pageNumber }).strict();
const include = { event: { select: { id: true, name: true } } } as const;
type Row = Prisma.MarketingReminderGetPayload<{ include: typeof include }>;
const present = (r: Row) => ({ id: r.id, event: r.event, occurrenceOn: iso(r.occurrenceOn), kind: r.kind, daysBefore: r.daysBefore, dueAt: r.dueAt, status: r.status, closedAt: r.closedAt });

export async function listReminders(ctx: Context, q: z.output<typeof reminderQuery>) {
  const where = { scopeId: ctx.scopeId, createdBy: ctx.actorId };
  const total = await ctx.tx.marketingReminder.count({ where });
  const rows = await ctx.tx.marketingReminder.findMany({ where, include, orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { id: 'asc' }], skip: (q.page - 1) * 20, take: 20 });
  return { total, page: q.page, items: rows.map(present) };
}
// A note at 09:00 on the clocks of the event, for the person who asked. One date only: next year needs a new decision.
export async function createReminder(ctx: Context, input: unknown) {
  const v = validateFields(fields, input);
  const event = await findEvent(ctx, ctx.scopeId, v.eventId);
  if (event.status !== 'VERIFIED') throw failure('EVENT_UNVERIFIED');
  if (!occurrenceOn(event, v.occurrenceOn)) throw failure('INVALID_REQUEST', 'occurrenceOn: INVALID');
  const day = iso(new Date(Date.parse(v.occurrenceOn) - v.daysBefore * 86400000));
  const dueAt = toInstant(day + 'T09:00', event.timezone);
  if (dueAt.getTime() <= Date.now()) throw failure('INVALID_REQUEST', 'daysBefore: PAST');
  const row = await ctx.tx.marketingReminder.create({ data: { ...v, occurrenceOn: new Date(v.occurrenceOn), dueAt, scopeId: ctx.scopeId, createdBy: ctx.actorId }, include });
  await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingReminder', row.id, 'SCHEDULE_REMINDER_CREATED');
  return present(row);
}
export async function cancelReminder(ctx: Context, id: string, input: unknown) {
  validateFields(z.object({}).strict(), input);
  const own = { id, scopeId: ctx.scopeId, createdBy: ctx.actorId };
  if (!await ctx.tx.marketingReminder.count({ where: own })) throw failure('NOT_FOUND');
  const { count } = await ctx.tx.marketingReminder.updateMany({ where: { ...own, status: 'PENDING' }, data: { status: 'CANCELLED', closedAt: new Date(), closedBy: ctx.actorId } });
  if (!count) throw failure('INVALID_TRANSITION');
  await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingReminder', id, 'SCHEDULE_REMINDER_CANCELLED');
  return present(await ctx.tx.marketingReminder.findUniqueOrThrow({ where: { id }, include }));
}

const wording: Record<MarketingReminderKind, string> = { PREPARE_CONTENT: 'Prepare the content.', REVIEW_DISCOUNTS: 'Review the discounts.', REVIEW_CAMPAIGNS: 'Review the approved campaigns.' };
// Stores the notification and the result together. It needs no queue and starts, approves or changes nothing.
export async function sendReminder(tx: Prisma.TransactionClient, id: string) {
  const [taken] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "MarketingReminder" WHERE id = ${id} AND status = 'PENDING' FOR UPDATE SKIP LOCKED`;
  if (!taken) return;
  const row = await tx.marketingReminder.findUniqueOrThrow({ where: { id }, include: { event: true, createdByUser: true } });
  const { event, createdByUser: user } = row;
  const access = await resolveAccess(tx, { id: user.id, role: user.role as UserRole, dealerId: user.dealerId, name: user.name, zoneId: user.zoneId });
  const send = access?.scopeId === row.scopeId && access.permissions.includes('MARKETING_MANAGE') && event.status === 'VERIFIED' && !!occurrenceOn(event, iso(row.occurrenceOn)) && today(event.timezone) <= iso(row.occurrenceOn);
  if (send) await tx.notification.create({ data: { userId: user.id, type: 'MARKETING_REMINDER', title: 'Marketing reminder: ' + event.name,
    message: event.name + ' is on ' + row.occurrenceOn.toLocaleDateString('en-IN', { timeZone: 'UTC', dateStyle: 'long' }) + '. ' + wording[row.kind], entityType: 'MarketingEvent', entityId: event.id } });
  await tx.marketingReminder.update({ where: { id }, data: { status: send ? 'SENT' : 'SKIPPED', closedAt: new Date() } });
  await recordSchedule(tx, row.scopeId, null, 'MarketingReminder', id, send ? 'SCHEDULE_REMINDER_SENT' : 'SCHEDULE_REMINDER_SKIPPED');
}

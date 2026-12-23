import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { Workspace } from './events';
import { channels } from './library-api';

const uid = z.string().uuid();
const at = z.string().datetime();
const day = z.string().date();
const text = z.string().nullable();
const count = z.number().int().nonnegative();
const named = z.object({ id: uid, name: z.string() });
const destination = z.object({ name: z.string(), synthetic: z.boolean() }).nullable();
export const states = ['PENDING','QUEUED','RUNNING','PAUSED','UNCERTAIN','COMPLETED','FAILED','CANCELLED'] as const;
export const schedule = z.object({ id: uid, scopeId: z.string(), channel: z.enum(channels), simulated: z.boolean(), status: z.enum(states), campaign: named, event: named.nullable(),
  eventOccurrenceOn: day.nullable(), account: destination, recipientCount: count.nullable(), runAt: at, localRunAt: z.string(), timezone: z.string(), generation: count, attemptCount: count,
  nextAttemptAt: at.nullable(), errorCode: text, cancellationReason: text, createdByName: z.string(), createdAt: at, completedAt: at.nullable(),
  attempts: z.array(z.object({ number: count, startedAt: at, finishedAt: at.nullable(), outcome: z.enum(['COMPLETED','RETRY','INTERRUPTED','ABANDONED','UNCERTAIN','FAILED']).nullable(), errorCode: text,
    passed: count, failed: count, excluded: count, uncertain: count, waiting: count })) });
export type Schedule = z.infer<typeof schedule>;
export const candidate = z.object({ id: uid, name: z.string(), revision: count, updatedAt: at, channel: z.enum(channels), recipients: count, account: destination,
  event: z.object({ name: z.string(), status: z.string(), on: day.nullable() }).nullable(), promotion: z.object({ name: z.string(), startsAt: at, expiresAt: at }).nullable() });
export type Candidate = z.infer<typeof candidate>;
export const control = z.object({ stopped: z.boolean(), stoppedAt: at.nullable(), stoppedByName: text, reason: text, resumedAt: at.nullable(), resumedByName: text });
export const automation = z.object({ enabled: z.boolean(), queueConfigured: z.boolean(), queue: z.enum(['DISABLED','UNAVAILABLE','AVAILABLE']), scheduler: z.enum(['DISABLED','NOT_RUNNING','RUNNING']),
  lastRun: at.nullable(), dryRun: z.boolean(), liveAvailable: z.literal(false), channels: z.object({ email: z.boolean(), social: z.boolean() }), control });
export const kinds = ['PREPARE_CONTENT','REVIEW_DISCOUNTS','REVIEW_CAMPAIGNS'] as const;
export const usualDays = { PREPARE_CONTENT: '7', REVIEW_DISCOUNTS: '3', REVIEW_CAMPAIGNS: '1' } as const;
export const reminder = z.object({ id: uid, event: named, occurrenceOn: day, kind: z.enum(kinds), daysBefore: count, dueAt: at, status: z.enum(['PENDING','SENT','SKIPPED','CANCELLED']), closedAt: at.nullable() });

// The scheduler works in the background, so an open page asks again. Hidden tabs do not.
export function useLive({ owner, access }: Workspace) {
  const client = useQueryClient();
  const user = access.me.userId;
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void client.invalidateQueries({ queryKey: ['marketing', user, 'library', owner], predicate: q => String(q.queryKey[4]).startsWith('schedules') }); }, 10000);
    return () => clearInterval(timer);
  }, [client, user, owner]);
}

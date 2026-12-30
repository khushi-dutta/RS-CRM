import { z } from 'zod';
import { channels, content, templatePreview } from './library-api';
import { media } from './social-api';
import { states as scheduleStates } from './schedule-api';

const id = z.guid();
const nullable = z.string().nullable();
const count = z.number().int().nonnegative();
const counts = z.record(z.string(), count);
const mode = z.enum(['DRY_RUN', 'LIVE']);

export const studioBrand = z.object({
  companyName: nullable, contactNumber: nullable, website: nullable, bookingLink: nullable, logo: nullable, brandColor: nullable,
});
export const studioPreview = templatePreview.extend({
  media: media.nullable(), brand: studioBrand,
  event: z.object({ id, name: z.string(), on: z.string(), status: z.string() }).nullable(),
  offer: z.object({ discount: nullable, validUntil: nullable, code: nullable }).nullable(),
});
export const studioAi = z.object({
  enabled: z.boolean(), configured: z.boolean(), available: z.boolean(), provider: z.literal('MOCK').nullable(), reason: z.string(),
});
export const studioSave = z.object({
  id, target: z.enum(['campaign', 'template']), channel: z.enum(channels), revision: count.optional(), updatedAt: z.string().datetime().optional(),
});
export const studioGenerated = z.object({
  provider: z.literal('MOCK'), draft: z.literal(true), variations: z.array(content).min(2).max(3),
});

const delivery = z.object({
  channel: z.enum(channels), mode, records: count, attempts: count, accepted: count, delivered: count, published: count,
  failed: count, uncertain: count, cancelled: count, pending: count, queued: count, processing: count, simulatedPassed: count.nullable(),
});
const period = z.object({ from: z.string(), to: z.string() });
export const historicalReport = z.object({
  period, campaigns: z.object({ total: count, status: counts, byChannel: z.array(z.object({ channel: z.enum(channels), campaigns: count })) }),
  approvals: counts, delivery: z.array(delivery.extend({ simulatedPassed: count.nullable() })),
  current: z.object({ audiences: count, activeOffers: count, consent: counts, providerSuppression: count }),
  occurrences: z.array(z.object({ eventId: id.nullable(), name: nullable, on: nullable, campaigns: count })),
  unavailable: z.array(z.string()),
  comparison: z.object({ total: count, page: count, items: z.array(z.object({ id, name: z.string(), status: z.string(),
    createdAt: z.string().datetime(), channels: z.array(z.enum(channels)), delivery: z.array(delivery) })).max(20) }),
  campaignOptions: z.array(z.object({ id, name: z.string() })).max(100),
});

export const schedulerReport = z.object({
  period, total: count, page: count, reminders: counts,
  modes: z.array(z.object({ mode, status: counts, upcoming: count, retries: count, abandoned: count })),
  occurrences: z.array(z.object({ eventId: id.nullable(), name: nullable, on: nullable, mode, schedules: count })),
  items: z.array(z.object({
    id, mode, channel: z.enum(channels), status: z.enum(scheduleStates), generation: count, runAt: z.string().datetime(),
    completedAt: nullable, errorCode: nullable, eventOccurrenceOn: nullable,
    event: z.object({ id, name: z.string() }).nullable(), campaign: z.object({ id, name: z.string() }),
    startDelayMs: z.number().nullable(), latest: z.object({
      number: count, outcome: nullable, passed: count.nullable(), failed: count.nullable(),
      excluded: count.nullable(), uncertain: count.nullable(), waiting: count.nullable(),
    }).nullable(),
  })).max(20),
});

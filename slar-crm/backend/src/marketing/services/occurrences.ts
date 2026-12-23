import { MarketingEvent } from '@prisma/client';
import { failure } from '../utils/errors';
import { Context } from './access';
import { iso, occurrences } from './calendar';
import { findEvent } from './events';

export const occurrenceOn = (event: MarketingEvent, on: string) => occurrences(event, on, on).find(o => o.on === on) ?? null;

// The chosen date has to be a real date of the event. Without a choice nothing is assumed.
export async function requireOccurrence(ctx: Context, v: { eventId: string | null; eventOccurrenceOn: string | null }) {
  if (!v.eventOccurrenceOn) return null;
  if (!v.eventId || !occurrenceOn(await findEvent(ctx, ctx.scopeId, v.eventId), v.eventOccurrenceOn))
    throw failure('INVALID_REQUEST', 'eventOccurrenceOn: INVALID');
  return new Date(v.eventOccurrenceOn);
}

// The date a stored record means. An event that does not repeat has only one. For a yearly event the year must have been chosen.
export function meantOccurrence(event: MarketingEvent, chosen: Date | null) {
  if (event.fixedAnnual && !chosen) throw failure('OCCURRENCE_REQUIRED');
  const found = occurrenceOn(event, iso(chosen ?? event.eventDate));
  if (!found) throw failure('OCCURRENCE_REQUIRED');
  return found;
}

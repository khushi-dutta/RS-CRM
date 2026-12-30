import { MarketingEvent, MarketingEventCategory, MarketingEventStatus } from '@prisma/client';
import { z } from 'zod';
import { date, scopeKey, search, text, timestamp, timezone } from '../validation/common';
import { failure } from '../utils/errors';
import { Context, requireScope } from './access';

const day = date.refine(s => s >= '1900-01-01' && s <= '2200-12-31');
const category = z.nativeEnum(MarketingEventCategory);
const fixed = new Map([
  ['new year', '01-01'], ['नव वर्ष', '01-01'], ['republic day', '01-26'], ['गणतंत्र दिवस', '01-26'],
  ['independence day', '08-15'], ['स्वतंत्रता दिवस', '08-15'], ['gandhi jayanti', '10-02'],
  ['गांधी जयंती', '10-02'], ['christmas', '12-25'], ['क्रिसमस', '12-25'],
]);
const movable = /diwali|deepavali|holi|dussehra|raksha\s*bandhan|janmashtami|ganesh\s*chaturthi|navratri|\beid\b|दिवाली|दीपावली|होली|दशहरा|रक्षाबंधन|जन्माष्टमी|गणेश चतुर्थी|नवरात्रि|ईद/i;
const eventFields = z.object({
  name: text(120), category, description: text(1000).nullable(),
  region: text(80).nullable(), timezone,
  eventDate: day, startDate: day.nullable(), endDate: day.nullable(),
  fixedAnnual: z.boolean(), dateSource: text(240).nullable(), verify: z.boolean(),
}).strict();
export const version = z.object({ updatedAt: timestamp }).strict();
export const edit = eventFields.partial().extend(version.shape).strict().refine(v => Object.keys(v).length > 1);
const fields = eventFields.extend({
  description: eventFields.shape.description.default(null), region: eventFields.shape.region.default(null),
  timezone: timezone.default('Asia/Kolkata'), startDate: eventFields.shape.startDate.default(null),
  endDate: eventFields.shape.endDate.default(null), fixedAnnual: eventFields.shape.fixedAnnual.default(false),
  dateSource: eventFields.shape.dateSource.default(null), verify: eventFields.shape.verify.default(false),
});
const ms = 86400000;
export const eventInput = fields.refine(v => {
  const start = v.startDate ?? v.eventDate;
  const end = v.endDate ?? v.eventDate;
  if (start > v.eventDate || end < v.eventDate || (v.verify && !v.dateSource)) return false;
  if (!v.fixedAnnual) return true;
  if (movable.test(v.name) || Date.parse(end) - Date.parse(start) >= 365 * ms) return false;
  return v.category === 'COMPANY' || (['FESTIVAL', 'NATIONAL_HOLIDAY'].includes(v.category)
    && fixed.get(v.name.toLowerCase()) === v.eventDate.slice(5));
});
export const ownerQuery = z.object({ scopeId: scopeKey }).strict();
const integer = (max: number) => z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).pipe(z.number().max(max));
export const filters = ownerQuery.extend({
  from: day.optional(), to: day.optional(), category: category.optional(), region: text(80).optional(),
  status: z.nativeEnum(MarketingEventStatus).optional(), search: search.optional(),
  page: integer(10000).prefault('1'), limit: integer(100).prefault('30'), sort: z.enum(['asc','desc']).default('asc'),
}).strict();

export const iso = (d: Date) => d.toISOString().slice(0, 10);
export function today(zone = 'Asia/Kolkata', now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(now);
}
export function present(row: MarketingEvent) {
  return { ...row, eventDate: iso(row.eventDate), startDate: row.startDate && iso(row.startDate),
    endDate: row.endDate && iso(row.endDate) };
}

// Shift calendar components, never the local machine clock. Skip invalid leap-day projections.
export function occurrences(row: MarketingEvent, from: string, to: string) {
  const base = present(row);
  const result = [];
  const first = row.fixedAnnual ? Math.max(row.year, Number(from.slice(0, 4)) - 1) : row.year;
  const last = row.fixedAnnual ? Number(to.slice(0, 4)) + 1 : row.year;
  for (let year = first; year <= last; year++) {
    const shift = (d: string) => String(Number(d.slice(0, 4)) + year - row.year) + d.slice(4);
    const on = shift(base.eventDate);
    const start = shift(base.startDate ?? base.eventDate);
    const end = shift(base.endDate ?? base.eventDate);
    if (start > to || end < from || ![on, start, end].every(d => date.safeParse(d).success)) continue;
    result.push({ ...base, on, start, end });
  }
  return result;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
export async function listEvents(ctx: Context, q: z.output<typeof filters>, upcoming: boolean) {
  const current = today();
  const from = upcoming ? current : q.from;
  const to = upcoming ? iso(new Date(Date.parse(current) + 365 * ms)) : q.to;
  if (!from || !to || from > to || Date.parse(to) - Date.parse(from) > 365 * ms ||
      (upcoming && (q.from || q.to || q.status === 'ARCHIVED' || q.sort === 'desc'))) throw failure('INVALID_REQUEST');
  const scopeId = await requireScope(ctx, q.scopeId);
  const rows = await ctx.tx.marketingEvent.findMany({
    where: { scopeId, category: q.category, status: q.status ?? { not: 'ARCHIVED' },
      region: q.region && { contains: escapeLike(q.region), mode: 'insensitive' },
      name: q.search && { contains: escapeLike(q.search), mode: 'insensitive' },
      OR: [{ fixedAnnual: true }, { AND: [
        { OR: [{ startDate: { lte: new Date(to) } }, { eventDate: { lte: new Date(to) } }] },
        { OR: [{ endDate: { gte: new Date(from) } }, { eventDate: { gte: new Date(from) } }] },
      ] }] },
    take: 2001,
  });
  if (rows.length > 2000) throw failure('INVALID_REQUEST');
  const items = rows.flatMap(row => occurrences(row, from, to)).sort((a,b) =>
    (q.sort === 'asc' ? 1 : -1) * (a.start.localeCompare(b.start) || a.on.localeCompare(b.on) || a.id.localeCompare(b.id)));
  const offset = (q.page - 1) * q.limit;
  return { page: q.page, limit: q.limit, total: items.length, today: current, items: items.slice(offset, offset + q.limit) };
}

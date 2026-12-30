import { CustomerStatus, LeadStatus, MarketingAudience, MarketingSource, Prisma, RawLeadStatus } from '@prisma/client';
import { z } from 'zod';
import { Context, requireScope } from './access';
import { evaluateConsent } from './consent';
import { nextTime } from './discounts';
import { recordLibrary } from './audit';
import { boundedArray, email, pageNumber, scopeKey, search, text, timestamp, uuid, validate, validateFields } from '../validation/common';
import { failure } from '../utils/errors';

const unique = <T>(values: T[]) => [...new Set(values)];
const statuses = <T extends Record<string, string>>(values: T) => boundedArray(z.enum(values), 20).default([]).transform(unique);
const shape = z.object({
  sources: boundedArray(z.enum(MarketingSource), 3, 1).transform(unique),
  locations: boundedArray(text(80), 50).default([]).transform(list =>
    list.filter((v, i) => list.findIndex(o => o.toLowerCase() === v.toLowerCase()) === i)),
  rawLeadStatuses: statuses(RawLeadStatus), leadStatuses: statuses(LeadStatus), customerStatuses: statuses(CustomerStatus),
}).strict();
type Definition = z.output<typeof shape>;
// A status filter for a source that is not selected would have no effect, so refuse it.
const consistent = (v: Definition, ctx: z.RefinementCtx) => {
  for (const [field, source] of [['rawLeadStatuses','RAW_LEAD'], ['leadStatuses','LEAD'], ['customerStatuses','CUSTOMER']] as const)
    if (v[field].length && !v.sources.includes(source))
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: 'SOURCE_NOT_SELECTED' });
};
const definition = shape.superRefine(consistent);
const audienceFields = shape.extend({ name: text(120), description: text(1000).nullable().default(null) }).strict().superRefine(consistent);
export const outcomes = ['ELIGIBLE','MISSING','UNKNOWN','WITHDRAWN','UNSUBSCRIBED','SUPPRESSED'] as const;
export type Outcome = typeof outcomes[number];
export const audienceQuery = z.object({ scopeId: scopeKey, page: pageNumber, search: search.optional() }).strict();
export const audiencePreviewQuery = z.object({ scopeId: scopeKey, page: pageNumber, outcome: z.enum(outcomes).optional() }).strict();

// The schema has one array for raw and sales lead statuses, and both enums contain NEW and FOLLOW_UP.
// Stored values therefore carry their source.
const stored = (v: Definition) => ({
  sources: v.sources, locations: v.locations, customerStatuses: v.customerStatuses,
  leadStatuses: [...v.rawLeadStatuses.map(s => 'RAW_LEAD:' + s), ...v.leadStatuses.map(s => 'LEAD:' + s)],
});
function define(row: MarketingAudience): Definition {
  const pick = (prefix: string) => row.leadStatuses.filter(s => s.startsWith(prefix)).map(s => s.slice(prefix.length));
  const [raw, lead] = [pick('RAW_LEAD:'), pick('LEAD:')];
  // An unreadable stored filter must never widen the audience.
  if (raw.length + lead.length !== row.leadStatuses.length) throw failure('INVALID_REQUEST');
  return validate(definition, { sources: row.sources, locations: row.locations, rawLeadStatuses: raw,
    leadStatuses: lead, customerStatuses: row.customerStatuses });
}
const present = (row: MarketingAudience) => ({ id: row.id, scopeId: row.scopeId, name: row.name, description: row.description,
  ...define(row), createdBy: row.createdBy, createdAt: row.createdAt, updatedAt: row.updatedAt });

async function audience(ctx: Context, id: string, lock = false) {
  if (lock) await ctx.tx.$queryRaw`SELECT id FROM "MarketingAudience" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
  const row = await ctx.tx.marketingAudience.findFirst({ where: { scopeId: ctx.scopeId, id } });
  if (!row) throw failure('NOT_FOUND');
  return row;
}
export const getAudience = async (ctx: Context, id: string) => present(await audience(ctx, id));

export async function listAudiences(ctx: Context, q: z.output<typeof audienceQuery>) {
  const contains = q.search?.replace(/[\\%_]/g, '\\$&');
  const where: Prisma.MarketingAudienceWhereInput = { scopeId: await requireScope(ctx, q.scopeId),
    ...(contains ? { OR: [{ name: { contains, mode: 'insensitive' } }, { description: { contains, mode: 'insensitive' } }] } : {}) };
  const total = await ctx.tx.marketingAudience.count({ where });
  const rows = await ctx.tx.marketingAudience.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    skip: (q.page - 1) * 20, take: 20 });
  return { total, page: q.page, items: rows.map(present) };
}

export async function createAudience(ctx: Context, input: unknown) {
  const { name, description, ...filters } = validateFields(audienceFields, input);
  const row = await ctx.tx.marketingAudience.create({ data: { name, description, ...stored(filters),
    scopeId: ctx.scopeId, createdBy: ctx.actorId } });
  await recordLibrary(ctx, 'MarketingAudience', row.id, 'AUDIENCE_CREATED');
  return present(row);
}

export async function editAudience(ctx: Context, id: string, input: unknown) {
  const { updatedAt, audience: fields } = validateFields(z.object({ updatedAt: timestamp, audience: audienceFields }).strict(), input);
  const row = await audience(ctx, id, true);
  if (Date.parse(updatedAt) !== row.updatedAt.getTime()) throw failure('STALE_REVISION');
  // A submitted campaign must keep the audience definition its reviewer saw.
  if (await ctx.tx.marketingCampaign.count({ where: { scopeId: ctx.scopeId, audienceId: id,
    OR: [{ status: { not: 'DRAFT' } }, { approvalRecords: { some: {} } }] } })) throw failure('INVALID_TRANSITION');
  const { name, description, ...filters } = fields;
  const result = await ctx.tx.marketingAudience.update({ where: { scopeId_id: { scopeId: ctx.scopeId, id } },
    data: { name, description, ...stored(filters), updatedAt: nextTime(row) } });
  await recordLibrary(ctx, 'MarketingAudience', id, 'AUDIENCE_UPDATED');
  return present(result);
}

type SourceRow = { id: string; name: string; email: string | null; createdAt: Date; source: MarketingSource };
const priority: MarketingSource[] = ['CUSTOMER','LEAD','RAW_LEAD'];
const recordLimit = 20000;

// Current CRM rows of the authorized owner only. A location is a six-digit pincode or a city;
// sales leads and customers also match on their zone name.
async function sourceRows(ctx: Context, v: Definition): Promise<SourceRow[]> {
  const same = (value: string) => ({ equals: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const });
  const plain = v.locations.map(l => /^\d{6}$/.test(l) ? { pincode: l } : { city: same(l) });
  const zoned = [...plain, ...v.locations.filter(l => !/^\d{6}$/.test(l)).map(l => ({ zone: { name: same(l) } }))];
  const only = <T>(list: T[]) => list.length ? { in: list } : undefined;
  const select = { id: true, name: true, email: true, createdAt: true } as const;
  const { dealerId } = ctx;
  const take = recordLimit + 1;
  const rows: SourceRow[] = [];
  const add = (source: MarketingSource, found: Omit<SourceRow, 'source'>[]) => {
    for (const row of found) rows.push({ ...row, source });
    if (rows.length > recordLimit) throw failure('INVALID_REQUEST', 'locations: TOO_MANY_RECORDS');
  };
  if (v.sources.includes('RAW_LEAD')) add('RAW_LEAD', await ctx.tx.rawLead.findMany({ take, select,
    where: { dealerId, status: only(v.rawLeadStatuses), ...(plain.length ? { OR: plain } : {}) } }));
  if (v.sources.includes('LEAD')) add('LEAD', await ctx.tx.lead.findMany({ take, select,
    where: { dealerId, status: only(v.leadStatuses), ...(zoned.length ? { OR: zoned } : {}) } }));
  if (v.sources.includes('CUSTOMER')) add('CUSTOMER', await ctx.tx.customer.findMany({ take, select,
    where: { dealerId, status: only(v.customerStatuses), ...(zoned.length ? { OR: zoned } : {}) } }));
  return rows;
}

// Current consent for any number of normalized addresses, in input order.
export async function currentOutcomes(ctx: Context, emails: string[]): Promise<Outcome[]> {
  const result: Outcome[] = [];
  for (let i = 0; i < emails.length; i += 500) {
    const decisions = await evaluateConsent(ctx, { scopeId: ctx.scopeId, channel: 'EMAIL', emails: emails.slice(i, i + 500) });
    for (const { allowed, status, suppressed } of decisions)
      // A grant that is blocked by a suppression reason or is not yet effective is not eligible.
      result.push(allowed ? 'ELIGIBLE' : ['WITHDRAWN','UNSUBSCRIBED'].includes(status) ? status as Outcome :
        suppressed ? 'SUPPRESSED' : status === 'MISSING' ? 'MISSING' : 'UNKNOWN');
  }
  return result;
}

export type Destination = { email: string; displayName: string | null; outcome: Outcome;
  source: { type: MarketingSource; id: string }; sources: MarketingSource[] };

// Reusable resolution for previews and later campaigns. Reads only and stores nothing.
export async function resolveAudience(ctx: Context, target: { audienceId: string } | { filters: unknown }) {
  await requireScope(ctx, ctx.scopeId);
  const filters = 'audienceId' in target ? define(await audience(ctx, validate(uuid, target.audienceId))) :
    validateFields(definition, target.filters);
  const rows = await sourceRows(ctx, filters);
  // Customer before sales lead before raw lead, then newest, then id.
  rows.sort((a, b) => priority.indexOf(a.source) - priority.indexOf(b.source) ||
    b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  const groups = new Map<string, SourceRow[]>();
  let missingEmail = 0, invalidEmail = 0;
  for (const row of rows) {
    if (!row.email?.trim()) { missingEmail++; continue; }
    const parsed = email.safeParse(row.email);
    if (!parsed.success) { invalidEmail++; continue; }
    const group = groups.get(parsed.data);
    if (group) group.push(row); else groups.set(parsed.data, [row]);
  }
  const emails = [...groups.keys()].sort();
  const decided = await currentOutcomes(ctx, emails);
  const destinations = emails.map((address, i): Destination => {
    const group = groups.get(address)!;
    // One address can belong to different people. Use a name only when every record agrees on it.
    const names = new Set(group.map(row => row.name.trim().replace(/\s+/g, ' ').toLowerCase()));
    return { email: address, displayName: names.size === 1 ? group[0].name.trim() || null : null, outcome: decided[i],
      source: { type: group[0].source, id: group[0].id }, sources: unique(group.map(row => row.source)) };
  });
  const count = (outcome: Outcome) => decided.filter(v => v === outcome).length;
  const from = (source: MarketingSource) => rows.filter(row => row.source === source).length;
  const validRecords = rows.length - missingEmail - invalidEmail;
  const eligible = count('ELIGIBLE');
  return { destinations, counts: {
    matched: rows.length, bySource: { RAW_LEAD: from('RAW_LEAD'), LEAD: from('LEAD'), CUSTOMER: from('CUSTOMER') },
    missingEmail, invalidEmail, validRecords, duplicateRecords: validRecords - emails.length, uniqueEmails: emails.length,
    eligible, excluded: emails.length - eligible,
    exclusions: { MISSING: count('MISSING'), UNKNOWN: count('UNKNOWN'), WITHDRAWN: count('WITHDRAWN'),
      UNSUBSCRIBED: count('UNSUBSCRIBED'), SUPPRESSED: count('SUPPRESSED') },
  } };
}

// Rows a later campaign may store as MarketingRecipient. Nothing is written here, and consent must be
// evaluated again immediately before any delivery.
export async function recipientSnapshots(ctx: Context, audienceId: string, campaignId: string, resolved = resolveAudience(ctx, { audienceId })) {
  const { destinations } = await resolved;
  const eligible = destinations.filter(d => d.outcome === 'ELIGIBLE');
  const ids = new Map<string, string>();
  for (let i = 0; i < eligible.length; i += 500)
    for (const row of await ctx.tx.marketingConsent.findMany({ select: { id: true, email: true },
      where: { scopeId: ctx.scopeId, channel: 'EMAIL', email: { in: eligible.slice(i, i + 500).map(d => d.email) } } })) ids.set(row.email, row.id);
  const link = { RAW_LEAD: 'rawLeadId', LEAD: 'leadId', CUSTOMER: 'customerId' } as const;
  return eligible.map(d => ({ scopeId: ctx.scopeId, campaignId, email: d.email, displayName: d.displayName,
    eligibility: 'ELIGIBLE' as const, consentId: ids.get(d.email)!, [link[d.source.type]]: d.source.id }));
}

export const mask = (address: string) => address[0] + '***' + address.slice(address.lastIndexOf('@'));
export async function previewAudience(ctx: Context, q: z.output<typeof audiencePreviewQuery>, target: { audienceId: string } | { filters: unknown }) {
  const { destinations, counts } = await resolveAudience(ctx, target);
  const rows = destinations.filter(d => !q.outcome || d.outcome === q.outcome);
  return { counts, page: q.page, total: rows.length, items: rows.slice((q.page - 1) * 20, q.page * 20).map(d =>
    ({ email: mask(d.email), displayName: d.displayName, sources: d.sources, outcome: d.outcome })) };
}

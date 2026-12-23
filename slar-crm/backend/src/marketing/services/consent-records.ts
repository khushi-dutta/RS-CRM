import { MarketingConsent, MarketingConsentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { Context } from './access';
import { nextTime } from './discounts';
import { recordLibrary } from './audit';
import { channel, consentActions, email, pageNumber, text, timestamp, validateFields } from '../validation/common';
import { failure } from '../utils/errors';

export const consentSources = ['SIGNED_FORM','WEBSITE_FORM','EMAIL_REQUEST','PHONE_CALL','IN_PERSON','OTHER'] as const;
export const consentOperations = ['GRANT','WITHDRAW','UNSUBSCRIBE','SUPPRESS','RELEASE'] as const;
const change = z.object({
  email, operation: z.enum(consentOperations), source: z.enum(consentSources), evidence: text(500).refine(v => v.length >= 10, 'TOO_SHORT'),
  // Required when a record exists, so a decision is always based on its current state.
  updatedAt: timestamp.nullable().default(null),
}).strict();
const searchFields = z.object({ page: pageNumber, search: text(254).optional(), channel: channel.optional(),
  status: z.nativeEnum(MarketingConsentStatus).optional() }).strict();

const entry = z.object({ operation: z.string(), status: z.nativeEnum(MarketingConsentStatus), source: z.string(),
  evidence: z.string().nullable(), actorId: z.string().nullable(), at: z.string() }).strict();
const metadata = z.object({ verification: z.literal('MANUAL_ASSERTION'), history: z.array(entry) }).strict();
type Entry = z.infer<typeof entry>;

function history(row: MarketingConsent): Entry[] {
  const parsed = metadata.safeParse(row.auditMetadata);
  // Keep the state of a record that was not written by this service.
  return parsed.success ? parsed.data.history : [{ operation: 'EXISTING', status: row.status, source: row.source,
    evidence: null, actorId: null, at: row.updatedAt.toISOString() }];
}
const present = (row: MarketingConsent) => ({ id: row.id, scopeId: row.scopeId, email: row.email, channel: row.channel,
  status: row.status, source: row.source, grantedAt: row.grantedAt, withdrawnAt: row.withdrawnAt,
  suppressionReason: row.suppressionReason, createdAt: row.createdAt, updatedAt: row.updatedAt,
  // No external verification exists yet. Every recorded grant is an administrator's assertion.
  verification: metadata.safeParse(row.auditMetadata).success ? 'MANUAL_ASSERTION' as const : 'UNSPECIFIED' as const });

export async function listConsents(ctx: Context, input: unknown) {
  const q = validateFields(searchFields, input);
  const where: Prisma.MarketingConsentWhereInput = { scopeId: ctx.scopeId, channel: q.channel, status: q.status,
    email: q.search ? { contains: q.search.toLowerCase().replace(/[\\%_]/g, '\\$&') } : undefined };
  const total = await ctx.tx.marketingConsent.count({ where });
  const rows = await ctx.tx.marketingConsent.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    skip: (q.page - 1) * 20, take: 20 });
  return { total, page: q.page, items: rows.map(present) };
}

export async function getConsent(ctx: Context, id: string) {
  const row = await ctx.tx.marketingConsent.findFirst({ where: { scopeId: ctx.scopeId, id } });
  if (!row) throw failure('NOT_FOUND');
  return { ...present(row), history: history(row).reverse() };
}

// One address per request. Actor and times come from the server.
export async function changeConsent(ctx: Context, input: unknown) {
  const v = validateFields(change, input);
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingConsent"
    WHERE "scopeId" = ${ctx.scopeId} AND email = ${v.email} AND channel = 'EMAIL' FOR UPDATE`;
  const row = await ctx.tx.marketingConsent.findUnique({
    where: { scopeId_email_channel: { scopeId: ctx.scopeId, email: v.email, channel: 'EMAIL' } } });
  if ((v.updatedAt ? Date.parse(v.updatedAt) : null) !== (row?.updatedAt.getTime() ?? null)) throw failure('STALE_REVISION');
  const status = row?.status ?? 'UNKNOWN';
  const blocked = status === 'SUPPRESSED' || !!row?.suppressionReason;
  const now = row ? nextTime(row) : new Date();
  const later = (from?: Date | null) => from && from > now ? from : now;
  const withdrawnAt = later(row?.grantedAt);
  let data: { status: MarketingConsentStatus; grantedAt?: Date | null; withdrawnAt?: Date | null; suppressionReason?: string | null };
  let action: typeof consentActions[number];
  if (v.operation === 'GRANT') {
    // An unsubscribe or suppression cannot be reversed by a manual assertion.
    if (blocked || !['UNKNOWN','WITHDRAWN'].includes(status)) throw failure('INVALID_TRANSITION');
    data = { status: 'GRANTED', grantedAt: now, withdrawnAt: null };
    action = 'CONSENT_RECORDED';
  } else if (v.operation === 'WITHDRAW') {
    if (blocked || ['WITHDRAWN','UNSUBSCRIBED'].includes(status)) throw failure('INVALID_TRANSITION');
    data = { status: 'WITHDRAWN', withdrawnAt };
    action = 'CONSENT_WITHDRAWN';
  } else if (v.operation === 'UNSUBSCRIBE') {
    if (status === 'UNSUBSCRIBED' || (blocked && row?.withdrawnAt)) throw failure('INVALID_TRANSITION');
    // Suppression is stricter, so it stays and the opt-out is remembered beside it.
    data = { status: blocked ? 'SUPPRESSED' : 'UNSUBSCRIBED', withdrawnAt };
    action = 'CONSENT_WITHDRAWN';
  } else if (v.operation === 'SUPPRESS') {
    if (blocked) throw failure('INVALID_TRANSITION');
    data = { status: 'SUPPRESSED', suppressionReason: v.evidence };
    action = 'SUPPRESSION_CHANGED';
  } else {
    if (!blocked) throw failure('INVALID_TRANSITION');
    // Releasing a suppression never restores an earlier grant.
    data = { status: row?.withdrawnAt ? 'UNSUBSCRIBED' : 'UNKNOWN', grantedAt: null, suppressionReason: null };
    action = 'SUPPRESSION_CHANGED';
  }
  const auditMetadata = { verification: 'MANUAL_ASSERTION', history: [...(row ? history(row) : []), {
    operation: v.operation, status: data.status, source: v.source, evidence: v.evidence, actorId: ctx.actorId, at: now.toISOString(),
  }] };
  const values = { ...data, source: 'MANUAL:' + v.source, auditMetadata };
  const result = row ? await ctx.tx.marketingConsent.update({ where: { id: row.id }, data: { ...values, updatedAt: now } }) :
    await ctx.tx.marketingConsent.create({ data: { ...values, scopeId: ctx.scopeId, email: v.email, channel: 'EMAIL' } });
  await recordLibrary(ctx, 'MarketingConsent', result.id, action);
  return present(result);
}

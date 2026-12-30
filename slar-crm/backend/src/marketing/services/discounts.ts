import { MarketingPromotion, Prisma } from '@prisma/client';
import { z } from 'zod';
import { Context, requireScope } from './access';
import { findEvent } from './events';
import { iso, occurrences, today } from './calendar';
import { requireOccurrence } from './occurrences';
import { calculate, customerFields, offerFields, validateOffer, Offer } from './discount-calculator';
import { scopeKey, search, uuid, validate, timestamp } from '../validation/common';
import { failure } from '../utils/errors';
import { recordDiscount } from './audit';

export const statuses = ['DRAFT','PENDING_APPROVAL','APPROVED','ACTIVE','EXPIRED','ARCHIVED'] as const;
const pageNumber = z.string().regex(/^[1-9]\d{0,3}$/).transform(Number);
export const listQuery = z.object({
  scopeId: scopeKey, page: pageNumber.prefault('1'), search: search.optional(),
  status: z.enum([...statuses,'REJECTED']).optional(), validity: z.enum(['current','future','expired']).optional(),
  projectCategory: z.enum(['RESIDENTIAL','COMMERCIAL']).optional(), location: search.optional(), eventId: uuid.optional(),
}).strict();
export const version = z.object({ revision: z.number().int().positive(), updatedAt: timestamp }).strict();
const previewInput = z.object({ offer: offerFields, customer: customerFields }).strict();
export const storedPreviewInput = z.object({ customer: customerFields }).strict();

export function fields(row: MarketingPromotion): Offer {
  return {
    name: row.name, description: row.description, code: row.code, discountType: row.discountType,
    discountValue: row.discountValue.toString(), currency: row.currency, maxDiscount: row.maxDiscount?.toString() ?? null,
    minOrder: row.minOrder?.toString() ?? null, minCapacityKw: row.minCapacityKw?.toString() ?? null,
    maxCapacityKw: row.maxCapacityKw?.toString() ?? null, projectCategories: row.projectCategories as Offer['projectCategories'],
    locations: row.locations, startsAt: row.startsAt.toISOString(), expiresAt: row.expiresAt.toISOString(),
    terms: row.terms, eventId: row.eventId, eventOccurrenceOn: row.eventOccurrenceOn && iso(row.eventOccurrenceOn),
  };
}

const approvalSelect = { id: true, status: true, comments: true, submittedAt: true, reviewedAt: true,
  submittedBy: true, reviewerId: true, revision: true } as const;
const include = { approvalRecords: { orderBy: [{ submittedAt: 'desc' as const }, { id: 'desc' as const }],
  take: 2, select: approvalSelect }, event: { select: { id: true, name: true, status: true } } } satisfies Prisma.MarketingPromotionInclude;
type Discount = Prisma.MarketingPromotionGetPayload<{ include: typeof include }>;
function present(row: Discount, now = new Date()) {
  const approval = row.approvalRecords[0] ?? null;
  let effectiveStatus: string = row.status;
  if (row.status !== 'ARCHIVED' && row.expiresAt <= now) effectiveStatus = 'EXPIRED';
  else if (row.status === 'DRAFT' && approval?.status === 'REJECTED') effectiveStatus = 'REJECTED';
  else if (['APPROVED','ACTIVE'].includes(row.status) && row.approvalRecords.length === 1 && approval?.status === 'APPROVED' && row.startsAt <= now)
    effectiveStatus = 'ACTIVE';
  return { ...fields(row), id: row.id, scopeId: row.scopeId, revision: row.revision,
    status: row.status, effectiveStatus, createdBy: row.createdBy, createdAt: row.createdAt, updatedAt: row.updatedAt,
    approval, event: row.event };
}

export async function discount(ctx: Context, id: string, lock = false) {
  if (lock) await ctx.tx.$queryRaw`SELECT id FROM "MarketingPromotion" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
  const row = await ctx.tx.marketingPromotion.findFirst({ where: { scopeId: ctx.scopeId, id }, include });
  if (!row) throw failure('NOT_FOUND');
  return row;
}
export function checkVersion(row: { revision: number; updatedAt: Date }, input: unknown) {
  const v = validate(version, input);
  if (v.revision !== row.revision || Date.parse(v.updatedAt) !== row.updatedAt.getTime()) throw failure('STALE_REVISION');
}
export const nextTime = (row: { updatedAt: Date }) => new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1));

// Returns the stored form of the chosen event date.
async function association(ctx: Context, offer: Offer) {
  const eventOccurrenceOn = await requireOccurrence(ctx, offer);
  if (!offer.eventId) return { eventOccurrenceOn };
  const event = await findEvent(ctx, ctx.scopeId, offer.eventId, true);
  const from = today(event.timezone, new Date(offer.startsAt));
  const to = today(event.timezone, new Date(Date.parse(offer.expiresAt) - 1));
  if (event.status === 'ARCHIVED' || Date.parse(to) - Date.parse(from) > 365 * 86400000 ||
      !occurrences(event, from, to).some(o => !offer.eventOccurrenceOn || o.on === offer.eventOccurrenceOn)) throw failure('INVALID_TRANSITION');
  return { eventOccurrenceOn };
}

export async function createDiscount(ctx: Context, input: unknown) {
  const offer = validateOffer(offerFields, input);
  const chosen = await association(ctx, offer);
  const row = await ctx.tx.marketingPromotion.create({ data: {
    ...offer, ...chosen, scopeId: ctx.scopeId, createdBy: ctx.actorId,
  }, include });
  await recordDiscount(ctx, row.id, 'DISCOUNT_CREATED');
  if (row.eventId) await recordDiscount(ctx, row.id, 'DISCOUNT_EVENT_CHANGED');
  return present(row);
}

export async function editDiscount(ctx: Context, id: string, input: unknown, replace: boolean) {
  const { offer, ...versionInput } = validateOffer(version.extend({ offer: offerFields }).strict(), input);
  // Establish event lock before promotion lock, consistent with event mutations.
  const chosen = await association(ctx, offer);
  const row = await discount(ctx, id, true);
  checkVersion(row, versionInput);
  if (row.status === 'PENDING_APPROVAL') throw failure('INVALID_TRANSITION');
  if (replace) {
    if (!row.approvalRecords.length || row.status === 'ARCHIVED' || row.revision === 2147483647)
      throw failure('INVALID_TRANSITION');
    await ctx.tx.marketingPromotion.update({ where: { id }, data: { status: 'ARCHIVED', updatedAt: nextTime(row) } });
    const result = await ctx.tx.marketingPromotion.create({ data: {
      ...offer, ...chosen, scopeId: ctx.scopeId, revision: row.revision + 1, createdBy: ctx.actorId,
    }, include });
    await recordDiscount(ctx, id, 'DISCOUNT_ARCHIVED');
    await recordDiscount(ctx, result.id, 'DISCOUNT_REVISION_CHANGED');
    if (row.eventId !== result.eventId || row.eventOccurrenceOn?.getTime() !== result.eventOccurrenceOn?.getTime()) await recordDiscount(ctx, result.id, 'DISCOUNT_EVENT_CHANGED');
    return present(result);
  }
  if (row.status !== 'DRAFT' || row.approvalRecords.length || row.revision === 2147483647) throw failure('INVALID_TRANSITION');
  const result = await ctx.tx.marketingPromotion.update({ where: { id }, data: {
    ...offer, ...chosen, revision: row.revision + 1, updatedAt: nextTime(row),
  }, include });
  await recordDiscount(ctx, id, 'DISCOUNT_EDITED');
  await recordDiscount(ctx, id, 'DISCOUNT_REVISION_CHANGED');
  if (row.eventId !== result.eventId || row.eventOccurrenceOn?.getTime() !== result.eventOccurrenceOn?.getTime()) await recordDiscount(ctx, id, 'DISCOUNT_EVENT_CHANGED');
  return present(result);
}

export async function archiveDiscount(ctx: Context, id: string, input: unknown) {
  const row = await discount(ctx, id, true);
  checkVersion(row, input);
  if (['ARCHIVED','PENDING_APPROVAL'].includes(row.status)) throw failure('INVALID_TRANSITION');
  const result = await ctx.tx.marketingPromotion.update({ where: { id }, data: { status: 'ARCHIVED', updatedAt: nextTime(row) }, include });
  await recordDiscount(ctx, id, 'DISCOUNT_ARCHIVED');
  return present(result);
}

export async function getDiscount(ctx: Context, id: string) {
  return present(await discount(ctx, id));
}
function activeWhere(now: Date): Prisma.MarketingPromotionWhereInput {
  return { status: { in: ['APPROVED','ACTIVE'] }, startsAt: { lte: now }, expiresAt: { gt: now },
    approvalRecords: { some: { status: 'APPROVED' }, none: { status: { not: 'APPROVED' } } } };
}
export async function listDiscounts(ctx: Context, q: z.output<typeof listQuery>) {
  const scopeId = await requireScope(ctx, q.scopeId);
  const now = new Date();
  const and: Prisma.MarketingPromotionWhereInput[] = [];
  if (q.search) {
    const contains = q.search.replace(/[\\%_]/g, '\\$&');
    and.push({ OR: [{ name: { contains, mode: 'insensitive' } }, { code: { contains, mode: 'insensitive' } }] });
  }
  if (q.status === 'ACTIVE') and.push(activeWhere(now));
  else if (q.status === 'EXPIRED') and.push({ status: { not: 'ARCHIVED' }, expiresAt: { lte: now } });
  else if (q.status === 'REJECTED') and.push({ status: 'DRAFT', expiresAt: { gt: now }, approvalRecords: { some: { status: 'REJECTED' } } });
  else if (q.status === 'APPROVED') and.push({ status: { in: ['APPROVED','ACTIVE'] }, startsAt: { gt: now }, expiresAt: { gt: now } });
  else if (q.status) and.push({ status: q.status, ...(q.status === 'ARCHIVED' ? {} : { expiresAt: { gt: now } }),
    ...(q.status === 'DRAFT' ? { approvalRecords: { none: { status: 'REJECTED' } } } : {}) });
  if (q.validity === 'current') and.push({ startsAt: { lte: now }, expiresAt: { gt: now } });
  if (q.validity === 'future') and.push({ startsAt: { gt: now } });
  if (q.validity === 'expired') and.push({ expiresAt: { lte: now } });
  if (q.projectCategory) and.push({ OR: [{ projectCategories: { isEmpty: true } }, { projectCategories: { has: q.projectCategory } }] });
  if (q.location) and.push({ OR: [{ locations: { isEmpty: true } }, { locations: { has: q.location.toLowerCase() } }] });
  const where = { scopeId, eventId: q.eventId, AND: and };
  const [total, rows] = await Promise.all([ctx.tx.marketingPromotion.count({ where }),
    ctx.tx.marketingPromotion.findMany({ where, include, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: (q.page-1)*20, take: 20 })]);
  return { total, page: q.page, items: rows.map(row => present(row, now)) };
}

export async function preview(ctx: Context, input: unknown, id?: string) {
  if (!id) {
    const { offer, customer } = validateOffer(previewInput, input);
    return calculate(offer, customer, new Date(), false);
  }
  const row = await discount(ctx, id);
  const { customer } = validate(storedPreviewInput, input);
  const approval = row.approvalRecords[0];
  const approved = ['APPROVED','ACTIVE'].includes(row.status) && row.approvalRecords.length === 1 && approval?.status === 'APPROVED' &&
    approval.revision === row.revision && !!approval.reviewerId && approval.reviewerId !== approval.submittedBy &&
    !!approval.reviewedAt && approval.reviewedAt <= new Date() &&
    await ctx.tx.user.count({ where: { id: { in: [approval.submittedBy, approval.reviewerId] }, dealerId: ctx.dealerId, isActive: true } }) === 2;
  return calculate(fields(row), customer, new Date(), approved);
}

export async function metrics(ctx: Context) {
  const active = await ctx.tx.marketingPromotion.count({ where: { scopeId: ctx.scopeId, ...activeWhere(new Date()) } });
  const pending = await ctx.tx.marketingApproval.count({ where: { scopeId: ctx.scopeId, status: 'PENDING' } });
  return { active, pending };
}

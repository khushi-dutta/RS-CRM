import { MarketingEvent } from '@prisma/client';
import { z } from 'zod';
import { Context, requireScope } from './access';
import { recordEvent } from './audit';
import { edit, eventInput, present, today, version } from './calendar';
import { failure } from '../utils/errors';
import { validate } from '../validation/common';

function values(ctx: Context, v: z.output<typeof eventInput>) {
  const { verify, eventDate, startDate, endDate, ...data } = v;
  return {
    ...data, year: Number(eventDate.slice(0,4)), eventDate: new Date(eventDate),
    startDate: startDate ? new Date(startDate) : null, endDate: endDate ? new Date(endDate) : null,
    status: verify ? 'VERIFIED' as const : 'DRAFT' as const,
    verifiedAt: verify ? new Date() : null, verifiedBy: verify ? ctx.actorId : null,
  };
}

export async function createEvent(ctx: Context, scope: string, input: unknown) {
  const fields = validate(eventInput, input);
  const scopeId = await requireScope(ctx, scope);
  const row = await ctx.tx.marketingEvent.create({ data: {
    ...values(ctx, fields), scopeId, createdBy: ctx.actorId,
  } });
  await recordEvent(ctx, row.id, 'EVENT_CREATED');
  return present(row);
}

export async function findEvent(ctx: Context, scope: string, id: string, lock = false) {
  const scopeId = await requireScope(ctx, scope);
  if (lock) {
    try {
      await ctx.tx.$queryRaw`SELECT id FROM "MarketingEvent" WHERE id = ${id} AND "scopeId" = ${scopeId} FOR UPDATE`;
    } catch (error) {
      // Raw SELECT FOR UPDATE reports the PostgreSQL serialization code in Prisma metadata.
      const e = error as { code?: string; meta?: { code?: string } };
      if (e.code === 'P2010' && e.meta?.code === '40001') throw failure('DATABASE_CONFLICT');
      throw error;
    }
  }
  const row = await ctx.tx.marketingEvent.findFirst({ where: { scopeId, id } });
  if (!row) throw failure('NOT_FOUND');
  return row;
}

function edited(ctx: Context, row: MarketingEvent, input: unknown) {
  const { updatedAt, ...patch } = validate(edit, input);
  const { name, description, eventDate, startDate, endDate, category, region, timezone, fixedAnnual, dateSource } = present(row);
  const v = validate(eventInput, { name, description, eventDate, startDate, endDate, category, region, timezone,
    fixedAnnual, dateSource, ...patch });
  // Never rewrite earlier virtual occurrences by moving an existing series.
  if ((fixedAnnual && (startDate ?? eventDate) < today(timezone)) ||
      (v.fixedAnnual && (v.startDate ?? v.eventDate) < today(v.timezone))) throw failure('INVALID_TRANSITION');
  return { updatedAt, data: values(ctx, v) };
}

export async function changeEvent(ctx: Context, scope: string, id: string, input: unknown,
  operation: 'edit' | 'archive' | 'restore') {
  const row = await findEvent(ctx, scope, id, true);
  if ((row.status === 'ARCHIVED') !== (operation === 'restore')) throw failure('INVALID_TRANSITION');
  const { updatedAt, data } = operation === 'edit' ? edited(ctx, row, input) : {
    ...validate(version, input), data: operation === 'archive' ? { status: 'ARCHIVED' as const } :
      { status: 'DRAFT' as const, verifiedAt: null, verifiedBy: null },
  };
  if (Date.parse(updatedAt) !== row.updatedAt.getTime()) throw failure('STALE_REVISION');
  const where = { scopeId: ctx.scopeId, eventId: id };
  if (await ctx.tx.marketingCampaign.count({ where }) || await ctx.tx.marketingPromotion.count({ where }))
    throw failure('INVALID_TRANSITION');
  const result = await ctx.tx.marketingEvent.update({
    where: { scopeId_id: { scopeId: ctx.scopeId, id } },
    data: { ...data, updatedAt: new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1)) },
  });
  await recordEvent(ctx, id, operation === 'edit' ? 'EVENT_UPDATED' :
    operation === 'archive' ? 'EVENT_ARCHIVED' : 'EVENT_RESTORED');
  if (row.fixedAnnual !== result.fixedAnnual) await recordEvent(ctx, id, 'EVENT_RECURRENCE_CHANGED');
  if (row.dateSource !== result.dateSource || row.verifiedAt?.getTime() !== result.verifiedAt?.getTime())
    await recordEvent(ctx, id, 'EVENT_VERIFICATION_CHANGED');
  return present(result);
}

import { MarketingExecutionMode, MarketingScheduleStatus, Prisma } from '@prisma/client';
import { failure } from '../utils/errors';
import type { Context } from './access';
import { recordSchedule } from './audit';

type Tx = Prisma.TransactionClient;
export const openStates = ['PENDING','QUEUED','RUNNING','PAUSED','UNCERTAIN'] as const satisfies readonly MarketingScheduleStatus[];
// A person can still change these. An unclear result needs a reconciliation instead.
export const changeable = ['PENDING','QUEUED','RUNNING','PAUSED'] as const satisfies readonly MarketingScheduleStatus[];
export const released = { claimToken: null, leaseUntil: null, queuedAt: null } as const;
// Something that should have started this long ago is not started any more. A person chooses a new time.
export const startLimit = 6 * 3600000;

export async function lockSchedule(tx: Tx, scopeId: string, id: string) {
  await tx.$queryRaw`SELECT id FROM "MarketingSchedule" WHERE "scopeId" = ${scopeId} AND id = ${id} FOR UPDATE`;
  const row = await tx.marketingSchedule.findFirst({ where: { scopeId, id } });
  if (!row) throw failure('NOT_FOUND');
  return row;
}
export const interruptAttempt = (tx: Tx, scheduleId: string) =>
  tx.marketingScheduleAttempt.updateMany({ where: { scheduleId, finishedAt: null }, data: { finishedAt: new Date(), outcome: 'INTERRUPTED' } });

export async function stopOf(tx: Tx, scopeId: string) {
  const row = await tx.marketingAutomationControl.findUnique({ where: { scopeId } });
  return row && !row.resumedAt ? row : null;
}

export async function cancelRow(tx: Tx, row: { id: string; scopeId: string; generation: number }, actorId: string, reason: string) {
  const now = new Date();
  await interruptAttempt(tx, row.id);
  await tx.marketingSchedule.update({ where: { id: row.id }, data: { ...released, status: 'CANCELLED', generation: row.generation + 1, nextAttemptAt: null,
    cancelledAt: now, cancelledBy: actorId, cancellationReason: reason } });
  await recordSchedule(tx, row.scopeId, actorId, 'MarketingSchedule', row.id, 'SCHEDULE_CANCELLED');
}
// Cancelling a campaign also ends its schedule. The caller holds the campaign.
export async function closeSchedules(ctx: Context, campaignId: string, reason: string) {
  const rows = await ctx.tx.marketingSchedule.findMany({ where: { scopeId: ctx.scopeId, campaignId, status: { in: [...changeable] } } });
  for (const row of rows) await cancelRow(ctx.tx, row, ctx.actorId, reason);
}

// Reasons that prove that the provider did not take the message or post, and that can pass by themselves.
export const repeatable = ['RATE_LIMITED','TRANSIENT','STOPPED','CONTAINER_EXPIRED','STORAGE_UNAVAILABLE'];
// A simulation stores an unclear answer as a failure with its reason, because the database allows no provider state on it.
const unclear = ['UNCERTAIN','NO_RESPONSE','PROVIDER_ERROR','UNEXPECTED_STATUS','NO_POST_ID'];
const answerTime = 2 * 60000;

export type Counts = { passed: number; failed: number; excluded: number; uncertain: number; waiting: number };
export async function countResults(tx: Tx, contentId: string, mode: MarketingExecutionMode): Promise<Counts> {
  const [row] = await tx.$queryRaw<[Counts]>`
    WITH d AS (SELECT status::text AS s, "completedAt" AS done, "errorCode" AS code, "publishStartedAt" AS asked, "lastAttemptAt" AS tried, channel::text AS channel,
        mode::text AS mode FROM "MarketingDelivery" WHERE "contentId" = ${contentId} AND mode = ${mode}::"MarketingExecutionMode"),
      r AS (SELECT CASE
        WHEN s IN ('PROVIDER_ACCEPTED','DELIVERED','PUBLISHED') OR s = 'PROCESSING' AND done IS NOT NULL THEN 'passed'
        WHEN s = 'CANCELLED' THEN 'excluded'
        WHEN s = 'UNCERTAIN' OR s = 'FAILED' AND mode = 'DRY_RUN' AND code IN (${Prisma.join(unclear)}) THEN 'uncertain'
        WHEN s = 'PROCESSING' AND (channel = 'EMAIL' OR asked IS NOT NULL) AND tried < ${new Date(Date.now() - answerTime)} THEN 'uncertain'
        WHEN s = 'FAILED' THEN 'failed' ELSE 'waiting' END AS k FROM d)
    SELECT count(*) FILTER (WHERE k = 'passed')::int AS passed, count(*) FILTER (WHERE k = 'failed')::int AS failed,
      count(*) FILTER (WHERE k = 'excluded')::int AS excluded, count(*) FILTER (WHERE k = 'uncertain')::int AS uncertain,
      count(*) FILTER (WHERE k = 'waiting')::int AS waiting FROM r`;
  return row;
}
export function verdict(c: Counts) {
  if (c.uncertain) return { status: 'UNCERTAIN', code: 'UNCERTAIN' } as const;
  if (!c.passed && c.failed) return { status: 'FAILED', code: 'DELIVERY_FAILED' } as const;
  return { status: 'COMPLETED', code: c.passed ? null : 'NOBODY_ELIGIBLE' } as const;
}

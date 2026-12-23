import { createHash } from 'crypto';
import { MarketingExecutionMode, Prisma } from '@prisma/client';
import { z } from 'zod';
import { marketingFlags } from '../config/feature-flags';
import { schedulerConfig } from '../config/scheduler';
import { failure } from '../utils/errors';
import { channel, pageNumber, scopeKey, text, timezone, uuid, validateFields } from '../validation/common';
import { Context } from './access';
import { requireApproval } from './approval-guard';
import { recordSchedule } from './audit';
import { localTime, toInstant } from './business-time';
import { iso, today } from './calendar';
import { checkVersion, version } from './discounts';
import { emailReady, Run } from './emails';
import { meantOccurrence } from './occurrences';
import { approvedText, postRow, requireReady } from './social-posts';
import type { SocialProvider } from './social-provider';
import { reconcile } from './social-publishing';
import { cancelRow, changeable, countResults, interruptAttempt, lockSchedule, openStates, released, stopOf, verdict } from './schedule-state';

const day = 86400000;
// Scheduling creates simulations only. No request field, header or address selects another mode.
const mode: MarketingExecutionMode = 'DRY_RUN';
const local = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
const plan = { runAt: local, timezone: timezone.default('Asia/Kolkata') };
const creation = version.extend({ campaignId: uuid, ...plan }).strict();
// Only decisions of people raise the generation, so progress of the scheduler does not make an open page stale.
const current = z.object({ generation: z.number().int().positive() }).strict();
export const scheduleQuery = z.object({ scopeId: scopeKey, page: pageNumber, view: z.enum(['open','problems','history']).default('open'), channel: channel.optional() }).strict();
export const candidateQuery = z.object({ scopeId: scopeKey, page: pageNumber }).strict();

const include = { campaign: { select: { id: true, name: true } }, event: { select: { id: true, name: true } }, socialAccount: { select: { displayName: true, isSynthetic: true } },
  createdByUser: { select: { name: true } }, attempts: { orderBy: { number: 'desc' as const }, take: 50 } } satisfies Prisma.MarketingScheduleInclude;
type Row = Prisma.MarketingScheduleGetPayload<{ include: typeof include }>;
const present = (r: Row) => ({ id: r.id, scopeId: r.scopeId, channel: r.channel, simulated: r.mode === 'DRY_RUN', status: r.status, campaign: r.campaign, event: r.event,
  eventOccurrenceOn: r.eventOccurrenceOn && iso(r.eventOccurrenceOn), account: r.socialAccount && { name: r.socialAccount.displayName, synthetic: r.socialAccount.isSynthetic },
  recipientCount: r.recipientCount, runAt: r.runAt, localRunAt: localTime(r.runAt, r.timezone), timezone: r.timezone, generation: r.generation, attemptCount: r.attemptCount,
  nextAttemptAt: r.nextAttemptAt, errorCode: r.errorCode, cancellationReason: r.cancellationReason, createdByName: r.createdByUser.name, createdAt: r.createdAt, completedAt: r.completedAt,
  attempts: r.attempts.map(a => ({ number: a.number, startedAt: a.startedAt, finishedAt: a.finishedAt, outcome: a.outcome, errorCode: a.errorCode,
    passed: a.passed, failed: a.failed, excluded: a.excluded, uncertain: a.uncertain, waiting: a.waiting })) });

export async function getSchedule(ctx: Context, id: string) {
  const row = await ctx.tx.marketingSchedule.findFirst({ where: { scopeId: ctx.scopeId, id }, include });
  if (!row) throw failure('NOT_FOUND');
  return present(row);
}
export async function listSchedules(ctx: Context, q: z.output<typeof scheduleQuery>) {
  const status = { open: { in: [...openStates] }, problems: { in: ['FAILED','UNCERTAIN'] }, history: { in: ['COMPLETED','FAILED','CANCELLED'] } }[q.view] as Prisma.EnumMarketingScheduleStatusFilter;
  const where = { scopeId: ctx.scopeId, channel: q.channel, status };
  const total = await ctx.tx.marketingSchedule.count({ where });
  const rows = await ctx.tx.marketingSchedule.findMany({ where, include, skip: (q.page - 1) * 20, take: 20,
    orderBy: q.view === 'open' ? [{ runAt: 'asc' }, { id: 'asc' }] : [{ updatedAt: 'desc' }, { id: 'asc' }] });
  return { total, page: q.page, items: rows.map(present) };
}

// Recipients or a post that this mode has not dealt with yet.
const untouched = { deliveryRecords: { none: { mode, status: { not: 'PENDING' as const } } } };
const unfinished: Prisma.MarketingCampaignWhereInput = { OR: [
  { contentRecords: { some: { channel: 'EMAIL' } }, recipientRecords: { some: untouched } },
  { contentRecords: { some: { channel: { not: 'EMAIL' }, deliveryRecords: { none: { mode, OR: [{ completedAt: { not: null } }, { publishStartedAt: { not: null } }] } } } } }] };
export async function listCandidates(ctx: Context, q: z.output<typeof candidateQuery>) {
  const where: Prisma.MarketingCampaignWhereInput = { AND: [{ scopeId: ctx.scopeId, status: 'APPROVED', cancelledAt: null, contentRecords: { some: { status: 'APPROVED' } },
    scheduleRecords: { none: { status: { in: [...openStates] } } } }, unfinished] };
  const total = await ctx.tx.marketingCampaign.count({ where });
  const rows = await ctx.tx.marketingCampaign.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: (q.page - 1) * 20, take: 20,
    include: { event: true, promotion: { select: { name: true, startsAt: true, expiresAt: true } }, _count: { select: { recipientRecords: true } },
      contentRecords: { orderBy: { revision: 'desc' }, take: 1, include: { socialAccount: { select: { displayName: true, isSynthetic: true } } } } } });
  return { total, page: q.page, items: rows.map(r => {
    const [content] = r.contentRecords;
    const on = r.eventOccurrenceOn ?? (r.event && !r.event.fixedAnnual ? r.event.eventDate : null);
    return { id: r.id, name: r.name, revision: r.revision, updatedAt: r.updatedAt, channel: content.channel, recipients: r._count.recipientRecords,
      account: content.socialAccount && { name: content.socialAccount.displayName, synthetic: content.socialAccount.isSynthetic },
      event: r.event && { name: r.event.name, status: r.event.status, on: on && iso(on) }, promotion: r.promotion };
  }) };
}

export async function recipientSummary(ctx: Context, campaignId: string) {
  const rows = await ctx.tx.marketingRecipient.findMany({ where: { scopeId: ctx.scopeId, campaignId }, orderBy: { id: 'asc' }, select: { id: true, email: true } });
  return { recipientCount: rows.length, recipientDigest: createHash('sha256').update(rows.map(r => r.id + ':' + r.email).join('\n')).digest('hex') };
}
function requireChannel(name: string) {
  const { requested } = marketingFlags();
  if (name === 'EMAIL' ? !requested.email : !requested.social) throw failure(name === 'EMAIL' ? 'EMAIL_DISABLED' : 'SOCIAL_DISABLED');
}
// Everything that has to hold at the planned time. Execution checks all of it again.
async function checkPlan(ctx: Context, campaignId: string, input: { runAt: string; timezone: string }) {
  if (!schedulerConfig().enabled) throw failure('SCHEDULER_DISABLED');
  const runAt = toInstant(input.runAt, input.timezone);
  if (runAt.getTime() <= Date.now()) throw failure('INVALID_REQUEST', 'runAt: PAST');
  if (runAt.getTime() > Date.now() + 366 * day) throw failure('INVALID_REQUEST', 'runAt: TOO_LATE');
  const campaign = await ctx.tx.marketingCampaign.findFirst({ where: { scopeId: ctx.scopeId, id: campaignId },
    include: { event: true, contentRecords: { orderBy: { revision: 'desc' }, take: 1 } } });
  const content = campaign?.contentRecords[0];
  if (!content) throw failure('NOT_FOUND');
  requireChannel(content.channel);
  await requireApproval(ctx, { scopeId: ctx.scopeId, campaignId, campaignRevision: campaign.revision, contentId: content.id, contentRevision: content.revision }, runAt);
  let recipients: { recipientCount: number | null; recipientDigest: string | null } = { recipientCount: null, recipientDigest: null };
  if (content.channel === 'EMAIL') {
    await emailReady(ctx, campaignId);
    recipients = await recipientSummary(ctx, campaignId);
  } else {
    const row = await postRow(ctx, campaignId);
    await requireReady(ctx, row, approvedText(row));
    const until = row.contentRecords[0].socialAccount?.tokenExpiresAt;
    if (until && until <= runAt) throw failure('ACCOUNT_UNAVAILABLE');
  }
  if (!await ctx.tx.marketingCampaign.count({ where: { AND: [{ id: campaignId }, unfinished] } })) throw failure('ALREADY_EXECUTED');
  let eventOccurrenceOn: Date | null = null;
  if (campaign.event) {
    const found = meantOccurrence(campaign.event, campaign.eventOccurrenceOn);
    const on = today(campaign.event.timezone, runAt);
    if (on > found.end || Date.parse(on) < Date.parse(found.on) - 60 * day) throw failure('INVALID_REQUEST', 'runAt: OUTSIDE_EVENT');
    eventOccurrenceOn = new Date(found.on);
  }
  return { campaign, content, runAt, recipients, eventOccurrenceOn };
}

export async function createSchedule(ctx: Context, input: unknown) {
  const { campaignId, runAt, timezone: zone, ...v } = validateFields(creation, input);
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingCampaign" WHERE "scopeId" = ${ctx.scopeId} AND id = ${campaignId} FOR UPDATE`;
  const p = await checkPlan(ctx, campaignId, { runAt, timezone: zone });
  checkVersion(p.campaign, v);
  const row = await ctx.tx.marketingSchedule.create({ data: { ...p.recipients, scopeId: ctx.scopeId, channel: p.content.channel, mode, campaignId, campaignRevision: p.campaign.revision,
    contentId: p.content.id, contentRevision: p.content.revision, socialAccountId: p.content.socialAccountId, eventId: p.campaign.eventId, eventOccurrenceOn: p.eventOccurrenceOn,
    runAt: p.runAt, timezone: zone, createdBy: ctx.actorId } });
  await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingSchedule', row.id, 'SCHEDULE_CREATED');
  return getSchedule(ctx, row.id);
}

async function take(ctx: Context, id: string, generation: number, states: readonly string[]) {
  const row = await lockSchedule(ctx.tx, ctx.scopeId, id);
  if (row.generation !== generation) throw failure('STALE_REVISION');
  if (!states.includes(row.status)) throw failure('INVALID_TRANSITION');
  return row;
}
// Every change by a person raises the generation. A job of an earlier generation finds nothing to do.
export async function reschedule(ctx: Context, id: string, input: unknown) {
  const { generation, ...v } = validateFields(current.extend(plan).strict(), input);
  const known = await ctx.tx.marketingSchedule.findFirst({ where: { scopeId: ctx.scopeId, id } });
  if (!known) throw failure('NOT_FOUND');
  const p = await checkPlan(ctx, known.campaignId, v);
  const row = await take(ctx, id, generation, ['PENDING','QUEUED','PAUSED']);
  if (p.campaign.revision !== row.campaignRevision || p.content.id !== row.contentId || p.recipients.recipientDigest !== row.recipientDigest) throw failure('RECIPIENTS_CHANGED');
  await ctx.tx.marketingSchedule.update({ where: { id }, data: { ...released, status: row.status === 'PAUSED' ? 'PAUSED' : 'PENDING', generation: generation + 1, nextAttemptAt: null,
    errorCode: null, runAt: p.runAt, timezone: v.timezone } });
  await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingSchedule', id, 'SCHEDULE_RESCHEDULED');
  return getSchedule(ctx, id);
}
export async function pauseSchedule(ctx: Context, id: string, input: unknown) {
  const { generation } = validateFields(current, input);
  await take(ctx, id, generation, ['PENDING','QUEUED','RUNNING']);
  await interruptAttempt(ctx.tx, id);
  await ctx.tx.marketingSchedule.update({ where: { id }, data: { ...released, status: 'PAUSED', generation: generation + 1, nextAttemptAt: null, pausedAt: new Date(), pausedBy: ctx.actorId } });
  await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingSchedule', id, 'SCHEDULE_PAUSED');
  return getSchedule(ctx, id);
}
export async function resumeSchedule(ctx: Context, id: string, input: unknown) {
  const { generation } = validateFields(current, input);
  const row = await take(ctx, id, generation, ['PAUSED']);
  // A start time that passed during the pause would mean an immediate start, so a person chooses a new one.
  if (!row.attemptCount && row.runAt.getTime() <= Date.now()) throw failure('INVALID_REQUEST', 'runAt: PAST');
  await ctx.tx.marketingSchedule.update({ where: { id }, data: { status: 'PENDING', generation: generation + 1 } });
  await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingSchedule', id, 'SCHEDULE_RESUMED');
  return getSchedule(ctx, id);
}
export async function cancelSchedule(ctx: Context, id: string, input: unknown) {
  const { generation, reason } = validateFields(current.extend({ reason: text(500) }).strict(), input);
  await cancelRow(ctx.tx, await take(ctx, id, generation, changeable), ctx.actorId, reason);
  return getSchedule(ctx, id);
}

// Looks at the stored results again, and for a real Instagram post also asks the provider. It never sends or publishes.
// While a result stays unclear, a person can close the schedule with a reason after checking outside the application.
export async function reconcileSchedule(run: Run, id: string, input: unknown, provider: SocialProvider) {
  const { generation, reason } = validateFields(current.extend({ reason: text(500).optional() }).strict(), input);
  const ask = await run(async ctx => {
    const row = await take(ctx, id, generation, ['UNCERTAIN']);
    if (row.mode === 'DRY_RUN' || row.channel === 'EMAIL') return [];
    return ctx.tx.marketingDelivery.findMany({ where: { scopeId: ctx.scopeId, contentId: row.contentId, mode: row.mode }, select: { id: true } });
  });
  for (const delivery of ask) await reconcile(run, delivery.id, provider);
  return run(async ctx => {
    const row = await take(ctx, id, generation, ['UNCERTAIN']);
    const { status, code } = verdict(await countResults(ctx.tx, row.contentId, row.mode));
    if (status === 'UNCERTAIN' && !reason) return getSchedule(ctx, id);
    await ctx.tx.marketingSchedule.update({ where: { id }, data: { status: status === 'UNCERTAIN' ? 'FAILED' : status, errorCode: status === 'UNCERTAIN' ? 'CLOSED_UNCERTAIN' : code,
      completedAt: new Date(), generation: generation + 1, cancellationReason: reason ?? null } });
    await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingSchedule', id, 'SCHEDULE_RECONCILED');
    return getSchedule(ctx, id);
  });
}

// ---- Emergency stop of the caller's company or dealer scope ----
export async function stopAutomation(ctx: Context, input: unknown) {
  const { reason } = validateFields(z.object({ reason: text(500) }).strict(), input);
  if (await stopOf(ctx.tx, ctx.scopeId)) throw failure('INVALID_TRANSITION');
  const data = { stoppedAt: new Date(), stoppedBy: ctx.actorId, reason, resumedAt: null, resumedBy: null };
  await ctx.tx.marketingAutomationControl.upsert({ where: { scopeId: ctx.scopeId }, create: { scopeId: ctx.scopeId, ...data }, update: data });
  await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingAutomationControl', ctx.scopeId, 'SCHEDULE_AUTOMATION_STOPPED');
  return controlState(ctx);
}
export async function resumeAutomation(ctx: Context, input: unknown) {
  validateFields(z.object({}).strict(), input);
  const row = await stopOf(ctx.tx, ctx.scopeId);
  if (!row) throw failure('INVALID_TRANSITION');
  await ctx.tx.marketingAutomationControl.update({ where: { scopeId: ctx.scopeId }, data: { resumedAt: new Date(Math.max(Date.now(), row.stoppedAt.getTime())), resumedBy: ctx.actorId } });
  await recordSchedule(ctx.tx, ctx.scopeId, ctx.actorId, 'MarketingAutomationControl', ctx.scopeId, 'SCHEDULE_AUTOMATION_RESUMED');
  return controlState(ctx);
}
export async function controlState(ctx: Context) {
  const row = await ctx.tx.marketingAutomationControl.findUnique({ where: { scopeId: ctx.scopeId } });
  const names = new Map((row ? await ctx.tx.user.findMany({ where: { id: { in: [row.stoppedBy, row.resumedBy ?? ''] } }, select: { id: true, name: true } }) : []).map(u => [u.id, u.name]));
  return { stopped: !!row && !row.resumedAt, stoppedAt: row?.stoppedAt ?? null, stoppedByName: names.get(row?.stoppedBy ?? '') ?? null, reason: row?.reason ?? null,
    resumedAt: row?.resumedAt ?? null, resumedByName: names.get(row?.resumedBy ?? '') ?? null };
}

import { MarketingCampaignStatus, MarketingChannel, MarketingExecutionMode, MarketingScheduleStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { Context } from './access';
import { metrics as promotionMetrics } from './discounts';
import { failure } from '../utils/errors';
import { pageNumber, scopeKey, uuid } from '../validation/common';

const day = z.string().date();
const dateNow = () => new Date().toISOString().slice(0,10);
const startDefault = () => new Date(Date.now() - 29 * 86400000).toISOString().slice(0,10);
export const analyticsQuery = z.object({
  scopeId: scopeKey, from: day.default(startDefault), to: day.default(dateNow),
  channel: z.nativeEnum(MarketingChannel).optional(), campaignId: uuid.optional(), eventId: uuid.optional(),
  promotionId: uuid.optional(), status: z.nativeEnum(MarketingCampaignStatus).optional(),
  eventOccurrenceOn: z.union([day, z.literal('unknown')]).optional(), scheduleStatus: z.nativeEnum(MarketingScheduleStatus).optional(),
  mode: z.nativeEnum(MarketingExecutionMode).optional(), page: pageNumber,
}).strict().refine(q => q.from <= q.to && (Date.parse(q.to) - Date.parse(q.from)) / 86400000 <= 365 && (!q.eventOccurrenceOn || !!q.eventId));

type Query = z.output<typeof analyticsQuery>;
const dates = (q: Query) => ({ gte: new Date(q.from), lt: new Date(Date.parse(q.to) + 86400000) });
async function filters(ctx: Context, q: Query) {
  const scopeId = ctx.scopeId;
  if (q.campaignId && !await ctx.tx.marketingCampaign.count({ where: { scopeId, id: q.campaignId } })) throw failure('NOT_FOUND');
  if (q.eventId && !await ctx.tx.marketingEvent.count({ where: { scopeId, id: q.eventId } })) throw failure('NOT_FOUND');
  if (q.promotionId && !await ctx.tx.marketingPromotion.count({ where: { scopeId, id: q.promotionId } })) throw failure('NOT_FOUND');
  const campaignBase: Prisma.MarketingCampaignWhereInput = {
    scopeId, id: q.campaignId, eventId: q.eventId, promotionId: q.promotionId, status: q.status,
    contentRecords: q.channel ? { some: { channel: q.channel } } : undefined,
  };
  const occurrence = q.eventOccurrenceOn === 'unknown' ? null : q.eventOccurrenceOn ? new Date(q.eventOccurrenceOn) : undefined;
  const campaign = { ...campaignBase, eventOccurrenceOn: occurrence };
  const time = dates(q);
  const schedules: Prisma.MarketingScheduleWhereInput = { scopeId, campaign: campaignBase, channel: q.channel, mode: q.mode,
    status: q.scheduleStatus, eventId: q.eventId, eventOccurrenceOn: occurrence, runAt: time };
  const delivery: Prisma.MarketingDeliveryWhereInput = { scopeId, campaign, channel: q.channel, mode: q.mode, createdAt: time };
  // The comparison cohort includes campaigns created in the interval and campaigns with activity in the interval.
  const cohort: Prisma.MarketingCampaignWhereInput = { ...campaign, OR: [
    { createdAt: time }, { deliveryRecords: { some: { scopeId, channel: q.channel, mode: q.mode, createdAt: time } } },
  ] };
  return { campaign, delivery, cohort, schedules, occurrence };
}

const channels = ['EMAIL','FACEBOOK','INSTAGRAM'] as const;
const modes = ['DRY_RUN','LIVE'] as const;
const byStatus = (rows: { status: string; _count: { _all: number } }[]) =>
  Object.fromEntries(rows.map(row => [row.status,row._count._all]));
const deliveryTotals = (rows: { status: string; _count: { _all: number }; _sum: { attemptCount: number | null } }[]) => {
  const counts = byStatus(rows);
  return { records: rows.reduce((n,r) => n + r._count._all,0), attempts: rows.reduce((n,r) => n + (r._sum.attemptCount ?? 0),0),
    pending: counts.PENDING ?? 0, queued: counts.QUEUED ?? 0, processing: counts.PROCESSING ?? 0,
    accepted: counts.PROVIDER_ACCEPTED ?? 0, delivered: counts.DELIVERED ?? 0,
    published: counts.PUBLISHED ?? 0, failed: counts.FAILED ?? 0, cancelled: counts.CANCELLED ?? 0, uncertain: counts.UNCERTAIN ?? 0 };
};

async function eventNames(ctx: Context, groups: { eventId: string | null }[]) {
  const ids = [...new Set(groups.flatMap(row => row.eventId ?? []))];
  const events = await ctx.tx.marketingEvent.findMany({ where: { scopeId: ctx.scopeId, id: { in: ids } }, select: { id: true, name: true } });
  return new Map(events.map(row => [row.id, row.name]));
}

async function campaignRows(ctx: Context, q: Query, exportAll = false) {
  const { cohort, delivery } = await filters(ctx, q);
  const total = await ctx.tx.marketingCampaign.count({ where: cohort });
  if (exportAll && total > 1000) throw failure('PAYLOAD_TOO_LARGE');
  const rows = await ctx.tx.marketingCampaign.findMany({ where: cohort,
    select: { id: true,name: true,status: true,createdAt: true, contentRecords: { select: { channel: true }, distinct: ['channel'],
      where: { channel: q.channel } } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    skip: exportAll ? undefined : (q.page-1)*20, take: exportAll ? 1000 : 20 });
  const where = { ...delivery, campaignId: { in: rows.map(row => row.id) } };
  const [grouped, simulated] = await Promise.all([
    ctx.tx.marketingDelivery.groupBy({ by: ['campaignId', 'channel', 'mode', 'status'], where,
      _count: { _all: true }, _sum: { attemptCount: true } }),
    q.mode === 'LIVE' ? [] : ctx.tx.marketingDelivery.groupBy({ by: ['campaignId', 'channel'],
      where: { ...where, mode: 'DRY_RUN', status: 'PROCESSING', completedAt: { not: null } }, _count: { _all: true } }),
  ]);
  const groups = new Map<string, typeof grouped>();
  for (const row of grouped) {
    const key = [row.campaignId, row.channel, row.mode].join('|');
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const simulations = new Map(simulated.map(row => [row.campaignId + '|' + row.channel, row._count._all]));
  return { total, page: q.page, items: rows.map(row => ({
    id: row.id, name: row.name, status: row.status, createdAt: row.createdAt, channels: row.contentRecords.map(content => content.channel),
    delivery: row.contentRecords.flatMap(({ channel }) => modes.filter(mode => !q.mode || q.mode === mode).map(mode => ({
      channel, mode, ...deliveryTotals(groups.get([row.id, channel, mode].join('|')) ?? []),
      simulatedPassed: mode === 'DRY_RUN' ? simulations.get(row.id + '|' + channel) ?? 0 : null,
    }))),
  })) };
}

export async function analytics(ctx: Context, q: Query) {
  const { campaign, cohort, delivery } = await filters(ctx,q);
  const [campaignGroups, grouped, consent, audiences, offers, approvals, comparison, campaignOptions, suppression, simulations, occurrences] = await Promise.all([
    ctx.tx.marketingCampaign.groupBy({ by: ['status'], where: cohort, _count: { _all: true } }),
    ctx.tx.marketingDelivery.groupBy({ by: ['channel','mode','status'], where: delivery, _count: { _all: true }, _sum: { attemptCount: true } }),
    ctx.tx.marketingConsent.groupBy({ by: ['status'], where: { scopeId: ctx.scopeId, channel: q.channel }, _count: { _all: true } }),
    ctx.tx.marketingAudience.count({ where: { scopeId: ctx.scopeId } }),
    promotionMetrics(ctx),
    ctx.tx.marketingApproval.groupBy({ by: ['status'], where: { scopeId:ctx.scopeId, submittedAt: dates(q), OR: [
      { campaign }, { content: { channel:q.channel, campaign } },
    ] }, _count: { _all:true } }),
    campaignRows(ctx,q),
    ctx.tx.marketingCampaign.findMany({ where: { scopeId: ctx.scopeId }, select: { id:true,name:true }, orderBy: [{ createdAt:'desc' },{id:'asc'}], take:100 }),
    ctx.tx.marketingProviderSuppression.count({ where: { sourceEvent: { scopeId: ctx.scopeId } } }),
    ctx.tx.marketingDelivery.groupBy({ by: ['channel'], where: { ...delivery, mode: q.mode === 'LIVE' ? 'LIVE' : 'DRY_RUN', status: 'PROCESSING', completedAt: { not: null } }, _count: { _all: true } }),
    ctx.tx.marketingCampaign.groupBy({ by: ['eventId', 'eventOccurrenceOn'], where: { AND: [cohort, { eventId: { not: null } }] },
      _count: { _all: true }, orderBy: [{ eventId: 'asc' }, { eventOccurrenceOn: 'asc' }], take: 100 }),
  ]);
  const channelCount = await Promise.all(channels.map(async channel => ({
    channel, campaigns: !q.channel || q.channel === channel ? await ctx.tx.marketingCampaign.count({ where: { AND:[cohort,{ contentRecords:{ some:{ channel } } }] } }) : 0,
  })));
  const names = await eventNames(ctx, occurrences);
  return { period: { from: q.from,to:q.to }, campaigns: { total: campaignGroups.reduce((n,r)=>n+r._count._all,0),
    status: byStatus(campaignGroups), byChannel: channelCount }, approvals: byStatus(approvals),
    delivery: channels.filter(c=>!q.channel||c===q.channel).flatMap(channel=>modes.filter(mode=>!q.mode||mode===q.mode).map(mode=>
      ({ channel,mode,...deliveryTotals(grouped.filter(row=>row.channel===channel&&row.mode===mode)),
        simulatedPassed: mode === 'DRY_RUN' ? simulations.find(row => row.channel === channel)?._count._all ?? 0 : null }))),
    current: { audiences, activeOffers: offers.active, consent: byStatus(consent), providerSuppression: suppression },
    occurrences: occurrences.map(row => ({ eventId: row.eventId, name: row.eventId ? names.get(row.eventId) ?? null : null, on: row.eventOccurrenceOn?.toISOString().slice(0, 10) ?? null, campaigns: row._count._all })),
    unavailable: ['OPENS', 'CLICKS', 'IMPRESSIONS', 'REVENUE', 'CONVERSIONS'], comparison, campaignOptions };
}

export function csvCell(value: unknown) {
  let text = String(value ?? '');
  // Prefix potentially executable spreadsheet cells even after leading whitespace.
  if (/^[\s\uFEFF]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g,'""') + '"';
}

export async function analyticsCsv(ctx: Context, q: Query) {
  const { items } = await campaignRows(ctx,q,true);
  const header = ['campaign_id','status','created_at','channel','mode','records','attempts','pending','queued','processing','accepted','delivered','published','simulated_passed','failed','cancelled','uncertain'];
  const rows = items.flatMap(row=>row.delivery.map(d=>[row.id,row.status,row.createdAt.toISOString(),d.channel,d.mode,d.records,d.attempts,d.pending,d.queued,d.processing,d.accepted,d.delivered,d.published,d.simulatedPassed,d.failed,d.cancelled,d.uncertain]));
  // Only explicit aggregate columns. No addresses, tokens, recipients, provider metadata, or credentials.
  return [header,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}


type LatestAttempt = {
  id: string;
  startedAt: Date | null;
  latestNumber: number | null;
  latestOutcome: string | null;
  passed: number | null;
  failed: number | null;
  excluded: number | null;
  uncertain: number | null;
  waiting: number | null;
};

export async function scheduleAnalytics(ctx: Context, q: Query) {
  const { schedules, occurrence } = await filters(ctx, q);
  const scopeId = ctx.scopeId;
  const modeSelection = modes.filter(mode => !q.mode || mode === q.mode);
  const [rows, total, groups, upcoming, retries, reminders, events] = await Promise.all([
    ctx.tx.marketingSchedule.findMany({ where: schedules, skip: (q.page - 1) * 20, take: 20,
      orderBy: [{ runAt: 'desc' }, { id: 'asc' }],
      select: { id: true, mode: true, channel: true, status: true, generation: true, runAt: true, completedAt: true,
        errorCode: true, eventOccurrenceOn: true, event: { select: { id: true, name: true } },
        campaign: { select: { id: true, name: true } } } }),
    ctx.tx.marketingSchedule.count({ where: schedules }),
    ctx.tx.marketingSchedule.groupBy({ by: ['mode', 'status'], where: schedules, _count: { _all: true } }),
    ctx.tx.marketingSchedule.groupBy({ by: ['mode'], where: {
      AND: [{ ...schedules, runAt: { gte: new Date() } }, { status: { in: ['PENDING', 'QUEUED', 'PAUSED'] } }],
    }, _count: { _all: true } }),
    Promise.all(modeSelection.map(async mode => {
      const current = { scopeId, schedule: { ...schedules, mode } };
      const [retries, abandoned] = await Promise.all([
        ctx.tx.marketingScheduleAttempt.count({ where: { ...current, outcome: 'RETRY' } }),
        ctx.tx.marketingScheduleAttempt.count({ where: { ...current, outcome: 'ABANDONED' } }),
      ]);
      return { mode, retries, abandoned };
    })),
    ctx.tx.marketingReminder.groupBy({ by: ['status'],
      where: { scopeId, eventId: q.eventId, occurrenceOn: occurrence ?? undefined, dueAt: dates(q) }, _count: { _all: true } }),
    ctx.tx.marketingSchedule.groupBy({ by: ['eventId', 'eventOccurrenceOn', 'mode'], where: {
      AND: [schedules, { eventId: { not: null } }],
    }, _count: { _all: true }, orderBy: [{ eventId: 'asc' }, { eventOccurrenceOn: 'asc' }, { mode: 'asc' }], take: 100 }),
  ]);
  const attempts = rows.length ? await ctx.tx.$queryRaw<LatestAttempt[]>`
    SELECT s.id, first_attempt."startedAt", latest.number AS "latestNumber", latest.outcome::text AS "latestOutcome",
      latest.passed, latest.failed, latest.excluded, latest.uncertain, latest.waiting
    FROM "MarketingSchedule" s
    LEFT JOIN LATERAL (
      SELECT a."startedAt" FROM "MarketingScheduleAttempt" a
      WHERE a."scopeId" = s."scopeId" AND a."scheduleId" = s.id AND a.generation = s.generation
      ORDER BY a."startedAt", a.number LIMIT 1
    ) first_attempt ON true
    LEFT JOIN LATERAL (
      SELECT a.number, a.outcome, a.passed, a.failed, a.excluded, a.uncertain, a.waiting FROM "MarketingScheduleAttempt" a
      WHERE a."scopeId" = s."scopeId" AND a."scheduleId" = s.id AND a.generation = s.generation
      ORDER BY a.number DESC LIMIT 1
    ) latest ON true
    WHERE s."scopeId" = ${scopeId} AND s.id IN (${Prisma.join(rows.map(row => row.id))})
  ` : [];
  const byId = new Map(attempts.map(attempt => [attempt.id, attempt]));
  const names = await eventNames(ctx, events);
  return {
    period: { from: q.from, to: q.to },
    modes: retries.map(row => ({
      ...row, status: byStatus(groups.filter(group => group.mode === row.mode)),
      upcoming: upcoming.find(group => group.mode === row.mode)?._count._all ?? 0,
    })),
    reminders: byStatus(reminders), total, page: q.page,
    occurrences: events.map(row => ({ eventId: row.eventId, name: row.eventId ? names.get(row.eventId) ?? null : null, on: row.eventOccurrenceOn?.toISOString().slice(0, 10) ?? null, mode: row.mode, schedules: row._count._all })),
    items: rows.map(row => {
      const attempt = byId.get(row.id);
      return { ...row, eventOccurrenceOn: row.eventOccurrenceOn?.toISOString().slice(0, 10) ?? null,
        startDelayMs: attempt?.startedAt ? attempt.startedAt.getTime() - row.runAt.getTime() : null,
        latest: attempt?.latestNumber ? { number: attempt.latestNumber, outcome: attempt.latestOutcome,
          passed: attempt.passed, failed: attempt.failed, excluded: attempt.excluded,
          uncertain: attempt.uncertain, waiting: attempt.waiting } : null,
      };
    }),
  };
}

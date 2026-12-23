import { randomUUID } from 'crypto';
import { MarketingChannel, MarketingSchedule } from '@prisma/client';
import { JwtPayload, UserRole } from '@slar-crm/shared';
import { prisma } from '../../lib/clients';
import { HttpError } from '../../utils/access';
import { marketingFlags } from '../config/feature-flags';
import { schedulerConfig } from '../config/scheduler';
import { failure } from '../utils/errors';
import { authorized } from './access';
import { recordSchedule } from './audit';
import { today } from './calendar';
import { EmailProvider, MockEmailProvider } from './email-provider';
import { attemptDelivery, Run, startExecution } from './emails';
import { meantOccurrence } from './occurrences';
import { sendReminder } from './reminders';
import { ScheduleJob, ScheduleQueue, scheduleWorker } from './schedule-queue';
import { Counts, countResults, lockSchedule, released, repeatable, startLimit, stopOf, verdict } from './schedule-state';
import { recipientSummary } from './schedules';
import { serializable } from './serializable';
import { MockSocialProvider, SocialProvider } from './social-provider';
import { advance, startPublication } from './social-publishing';

export type Providers = { email: () => EmailProvider; social: () => SocialProvider };
// Real providers are not wired up. Going live needs a separate decision and a change here.
const simulated: Providers = { email: () => new MockEmailProvider(), social: () => new MockSocialProvider() };

export const leaseTime = 60000;
export const maxAttempts = 8;
const backoff = (attempt: number) => Math.min(30000 * 2 ** (attempt - 1), 3600000);
const batch = 25;
// Passing conditions of this application. Everything else that a check refuses stays refused.
const temporary = ['DATABASE_CONFLICT','INTERNAL_ERROR','EMAIL_DISABLED','SOCIAL_DISABLED','MARKETING_DISABLED','STORAGE_UNAVAILABLE'];
const codeOf = (error: unknown) => error instanceof HttpError ? error.code ?? 'INTERNAL_ERROR' : 'INTERNAL_ERROR';

function openChannels(): MarketingChannel[] {
  const { requested, dryRun } = marketingFlags();
  // While dry run is off, a simulation could be mistaken for a real run.
  return !schedulerConfig().enabled || !dryRun ? [] : [...(requested.email ? ['EMAIL' as const] : []), ...(requested.social ? ['FACEBOOK' as const, 'INSTAGRAM' as const] : [])];
}

// ---- Dispatcher. Several processes may run it at the same time ----
// PostgreSQL decides, Redis only carries. A row is QUEUED before its job is added, and the job is added again until
// a worker took the row, so a crash or an outage between the two steps loses nothing.
export async function dispatch(queue: Pick<ScheduleQueue, 'ready' | 'add'> | null) {
  const now = new Date();
  for (const { id } of await prisma.marketingReminder.findMany({ where: { status: 'PENDING', dueAt: { lte: now } }, select: { id: true }, orderBy: { dueAt: 'asc' }, take: 100 }))
    await prisma.$transaction(tx => sendReminder(tx, id));
  for (const row of await prisma.marketingSchedule.findMany({ where: { status: { in: ['PENDING','QUEUED'] }, attemptCount: 0, runAt: { lt: new Date(now.getTime() - startLimit) } }, take: 100 }))
    await serializable(async tx => {
      const { count } = await tx.marketingSchedule.updateMany({ where: { id: row.id, generation: row.generation, status: { in: ['PENDING','QUEUED'] }, attemptCount: 0 },
        data: { ...released, status: 'FAILED', errorCode: 'MISSED', completedAt: now } });
      if (count) await recordSchedule(tx, row.scopeId, null, 'MarketingSchedule', row.id, 'SCHEDULE_FAILED');
    });
  for (const row of await prisma.marketingSchedule.findMany({ where: { status: 'RUNNING', leaseUntil: { lt: now } }, take: 100 })) await recover(row);
  if (!queue || !await queue.ready()) return;
  const channels = openChannels();
  if (channels.length) await prisma.$executeRaw`
    UPDATE "MarketingSchedule" SET status = 'QUEUED', "queuedAt" = ${now}, "nextAttemptAt" = NULL, "updatedAt" = ${now} WHERE id IN (
      SELECT s.id FROM "MarketingSchedule" s WHERE s.status = 'PENDING' AND coalesce(s."nextAttemptAt", s."runAt") <= ${now} AND s.channel::text = ANY(${channels as string[]})
        AND NOT EXISTS (SELECT 1 FROM "MarketingAutomationControl" c WHERE c."scopeId" = s."scopeId" AND c."resumedAt" IS NULL)
      ORDER BY s."runAt", s.id LIMIT 100 FOR UPDATE SKIP LOCKED)`;
  for (const row of await prisma.marketingSchedule.findMany({ where: { status: 'QUEUED' }, orderBy: { queuedAt: 'asc' }, take: 500 }))
    await queue.add({ scheduleId: row.id, generation: row.generation, attempt: row.attemptCount });
}

// The worker of this schedule is gone. Stored deliveries tell what was done, so a new attempt continues with the rest.
const recover = (row: MarketingSchedule) => serializable(async tx => {
  const current = await lockSchedule(tx, row.scopeId, row.id);
  if (current.status !== 'RUNNING' || current.claimToken !== row.claimToken || current.leaseUntil! > new Date()) return;
  await tx.marketingScheduleAttempt.updateMany({ where: { scheduleId: row.id, finishedAt: null }, data: { finishedAt: new Date(), outcome: 'ABANDONED' } });
  await again(tx, current, 'ABANDONED');
});
type Tx = Parameters<typeof lockSchedule>[0];
async function again(tx: Tx, row: MarketingSchedule, errorCode: string | null) {
  const used = await tx.marketingScheduleAttempt.count({ where: { scheduleId: row.id, generation: row.generation, outcome: { in: ['RETRY','ABANDONED'] } } });
  if (used < maxAttempts) {
    await tx.marketingSchedule.update({ where: { id: row.id }, data: { ...released, status: 'PENDING', errorCode, nextAttemptAt: new Date(Date.now() + backoff(Math.max(used, 1))) } });
    return;
  }
  const { uncertain } = await countResults(tx, row.contentId, row.mode);
  await conclude(tx, row, uncertain ? { status: 'UNCERTAIN', code: 'UNCERTAIN' } : { status: 'FAILED', code: 'RETRIES_EXHAUSTED' });
}
async function conclude(tx: Tx, row: MarketingSchedule, { status, code }: { status: 'COMPLETED' | 'FAILED' | 'UNCERTAIN'; code: string | null }) {
  await tx.marketingSchedule.update({ where: { id: row.id }, data: { ...released, status, errorCode: code, nextAttemptAt: null, completedAt: status === 'UNCERTAIN' ? null : new Date() } });
  await recordSchedule(tx, row.scopeId, null, 'MarketingSchedule', row.id, ({ COMPLETED: 'SCHEDULE_COMPLETED', FAILED: 'SCHEDULE_FAILED', UNCERTAIN: 'SCHEDULE_UNCERTAIN' } as const)[status]);
}

// ---- Worker ----
const claim = (job: ScheduleJob) => serializable(async tx => {
  await tx.$queryRaw`SELECT id FROM "MarketingSchedule" WHERE id = ${job.scheduleId} FOR UPDATE`;
  const row = await tx.marketingSchedule.findUnique({ where: { id: job.scheduleId } });
  // A second copy of a job, or a job from before a pause, change or cancellation, ends here.
  if (!row || row.status !== 'QUEUED' || row.generation !== job.generation || row.attemptCount !== job.attempt) return null;
  if (await stopOf(tx, row.scopeId) || !openChannels().includes(row.channel)) {
    await tx.marketingSchedule.update({ where: { id: row.id }, data: { ...released, status: 'PENDING' } });
    return null;
  }
  const token = randomUUID();
  const startedAt = new Date();
  const number = row.attemptCount + 1;
  await tx.marketingScheduleAttempt.create({ data: { scopeId: row.scopeId, scheduleId: row.id, number, generation: row.generation, startedAt } });
  await recordSchedule(tx, row.scopeId, null, 'MarketingSchedule', row.id, 'SCHEDULE_STARTED');
  return { token, row: await tx.marketingSchedule.update({ where: { id: row.id }, data: { status: 'RUNNING', attemptCount: number, queuedAt: null, claimToken: token,
    leaseUntil: new Date(startedAt.getTime() + leaseTime) } }) };
});

async function permitted(tx: Tx, row: MarketingSchedule, token: string) {
  const mine = await tx.marketingSchedule.count({ where: { id: row.id, status: 'RUNNING', claimToken: token } });
  return !!mine && !await stopOf(tx, row.scopeId) && openChannels().includes(row.channel);
}
// The last check, immediately before a provider is asked. A refusal here proves that nothing was sent.
const stopped = { outcome: 'REJECTED', code: 'STOPPED' } as const;
function guarded(providers: Providers, allowed: () => Promise<boolean>) {
  const check = async <T>(ask: () => Promise<T>) => await allowed().catch(() => false) ? ask() : stopped;
  const email = providers.email();
  const social = providers.social();
  return {
    email: { name: email.name, send: m => check(() => email.send(m)) } satisfies EmailProvider,
    social: { name: social.name, authorizationUrl: (...a) => social.authorizationUrl(...a), authorize: (...a) => social.authorize(...a), containerState: (...a) => social.containerState(...a),
      publishFacebook: (...a) => check(() => social.publishFacebook(...a)), createContainer: (...a) => check(() => social.createContainer(...a)),
      publishContainer: (...a) => check(() => social.publishContainer(...a)) } satisfies SocialProvider,
  };
}

async function execute(row: MarketingSchedule, token: string, providers: Providers) {
  if (row.mode !== 'DRY_RUN') throw failure('LIVE_DISABLED');
  // The person who scheduled it must still have access, with the role stored now.
  const user = await prisma.user.findUnique({ where: { id: row.createdBy } });
  if (!user?.isActive) throw failure('PERMISSION_DENIED');
  const identity: JwtPayload = { id: user.id, role: user.role as UserRole, dealerId: user.dealerId, name: user.name, zoneId: user.zoneId };
  const run: Run = async work => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await authorized(identity, 'MARKETING_MANAGE', async ctx => {
          if (ctx.scopeId !== row.scopeId) throw failure('SCOPE_DENIED');
          if (!await permitted(ctx.tx, row, token)) throw failure('SCHEDULE_INTERRUPTED');
          return work(ctx);
        });
      } catch (error) {
        if (codeOf(error) !== 'DATABASE_CONFLICT' || attempt === 6) throw error;
        await new Promise(resolve => setTimeout(resolve, attempt * 30 + Math.random() * 50));
      }
    }
  };
  const { email, social } = guarded(providers, () => permitted(prisma, row, token));
  const prepared = await run(async ctx => {
    const campaign = await ctx.tx.marketingCampaign.findFirst({ where: { scopeId: ctx.scopeId, id: row.campaignId }, include: { event: true } });
    const content = await ctx.tx.marketingContent.findFirst({ where: { scopeId: ctx.scopeId, id: row.contentId } });
    if (!campaign || !content || campaign.revision !== row.campaignRevision || content.revision !== row.contentRevision || content.socialAccountId !== row.socialAccountId ||
      campaign.eventId !== row.eventId) throw failure('STALE_REVISION');
    if (campaign.event && today(campaign.event.timezone) > meantOccurrence(campaign.event, row.eventOccurrenceOn).end) throw failure('EVENT_PASSED');
    const version = { revision: campaign.revision, updatedAt: campaign.updatedAt.toISOString() };
    if (row.channel !== 'EMAIL') return startPublication(ctx, campaign.id, version, row.mode);
    if ((await recipientSummary(ctx, campaign.id)).recipientDigest !== row.recipientDigest) throw failure('RECIPIENTS_CHANGED');
    await startExecution(ctx, campaign.id, version, row.mode);
    return null;
  });
  if (prepared) return advance(run, prepared, social);
  for (let after = ''; ;) {
    const now = new Date();
    const rows = await prisma.marketingDelivery.findMany({ where: { contentId: row.contentId, mode: row.mode, status: 'PENDING', id: { gt: after }, OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] },
      orderBy: { id: 'asc' }, take: batch, select: { id: true } });
    if (!rows.length) return;
    for (const { id } of rows) await attemptDelivery(run, id, email);
    after = rows[rows.length - 1].id;
  }
}

// Stores the end of an attempt. If the schedule was paused or cancelled meanwhile, that decision stays.
const finish = (row: MarketingSchedule, token: string, problem: string | null) => serializable(async tx => {
  const current = await lockSchedule(tx, row.scopeId, row.id);
  // Only answers that prove that nothing was sent are released for another try.
  await tx.marketingDelivery.updateMany({ where: { contentId: row.contentId, mode: row.mode, status: 'FAILED', errorCode: { in: repeatable }, attemptCount: { lt: maxAttempts }, campaign: { cancelledAt: null } },
    data: { status: 'PENDING', completedAt: null, publishStartedAt: null, containerId: null, containerExpiresAt: null, errorCode: null, nextRetryAt: new Date() } });
  if (current.claimToken !== token) return;
  const counts: Counts = await countResults(tx, row.contentId, row.mode);
  const interrupted = problem === 'SCHEDULE_INTERRUPTED';
  const retry = !interrupted && (problem ? temporary.includes(problem) : counts.waiting > 0);
  const result = problem && !retry ? { status: counts.uncertain ? 'UNCERTAIN' as const : 'FAILED' as const, code: problem } : verdict(counts);
  await tx.marketingScheduleAttempt.updateMany({ where: { scheduleId: row.id, finishedAt: null },
    data: { ...counts, finishedAt: new Date(), errorCode: problem ?? (retry ? null : result.code), outcome: interrupted ? 'INTERRUPTED' : retry ? 'RETRY' : result.status } });
  // After an emergency stop it waits for the explicit resume of the scope.
  if (interrupted) await tx.marketingSchedule.update({ where: { id: row.id }, data: { ...released, status: 'PENDING' } });
  else if (retry) await again(tx, current, problem);
  else await conclude(tx, current, result);
});

export async function perform(job: ScheduleJob, providers: Providers = simulated) {
  const taken = await claim(job);
  if (!taken) return;
  const { row, token } = taken;
  const lease = setInterval(() => { prisma.marketingSchedule.updateMany({ where: { id: row.id, claimToken: token }, data: { leaseUntil: new Date(Date.now() + leaseTime) } }).catch(() => {}); }, leaseTime / 4);
  let problem: string | null = null;
  try { await execute(row, token, providers); } catch (error) { problem = codeOf(error); } finally { clearInterval(lease); }
  // If even this fails, the lease ends and the dispatcher recovers the schedule.
  await finish(row, token, problem).catch(() => {});
}

// ---- Process ----
let running: { queue: ScheduleQueue | null } | null = null;
export function startAutomation(interval = 5000) {
  const { enabled, redisUrl, prefix } = schedulerConfig();
  if (!enabled || running) return null;
  const queue = redisUrl ? new ScheduleQueue({ redisUrl, prefix }) : null;
  const worker = redisUrl ? scheduleWorker({ redisUrl, prefix }, job => perform(job)) : null;
  running = { queue };
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    // Errors can contain connection details, so only the fact is reported.
    try { await dispatch(queue); if (queue && await queue.ready()) await queue.beat(); } catch { console.error('Marketing scheduler pass failed'); } finally { busy = false; }
  };
  const timer = setInterval(tick, interval);
  timer.unref();
  void tick();
  return { stop: async () => { clearInterval(timer); running = null; await worker?.close(); await queue?.close(); } };
}

export async function automationHealth() {
  const { enabled, redisUrl } = schedulerConfig();
  const queue = running?.queue ?? null;
  const ready = !!queue && await queue.ready();
  const lastRun = ready ? await queue.lastBeat() : null;
  return { enabled, queueConfigured: !!redisUrl, queue: !enabled ? 'DISABLED' as const : ready ? 'AVAILABLE' as const : 'UNAVAILABLE' as const,
    scheduler: !enabled ? 'DISABLED' as const : lastRun ? 'RUNNING' as const : 'NOT_RUNNING' as const, lastRun };
}

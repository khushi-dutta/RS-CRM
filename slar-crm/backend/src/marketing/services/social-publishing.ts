import { MarketingExecutionMode, Prisma } from '@prisma/client';
import { z } from 'zod';
import { signedFileUrl } from '../../utils/s3';
import { socialBlockers } from '../config/social';
import { marketingFlags } from '../config/feature-flags';
import { failure } from '../utils/errors';
import { validateFields } from '../validation/common';
import { Context } from './access';
import { requireApproval } from './approval-guard';
import { recordSocial } from './audit';
import { checkVersion, version } from './discounts';
import type { Run } from './emails';
import { serializable } from './serializable';
import { accountState, lockAccount, readCredential } from './social-accounts';
import { answerTimeout, approvedText, getPost, postRow, PostRow, publicationState, requireReady } from './social-posts';
import { Account, MockSocialProvider, Platform, Post, Refusal, simulations, SocialProvider } from './social-provider';

const containerLife = 24 * 3600000;

function requireMode(ctx: Context, mode: MarketingExecutionMode) {
  if (mode === 'LIVE') {
    // No role holds MARKETING_PUBLISH, so this is closed even when every setting is present.
    if (!ctx.permissions.includes('MARKETING_PUBLISH') || socialBlockers().length) throw failure('LIVE_DISABLED');
    return;
  }
  const flags = marketingFlags();
  if (!flags.requested.social) throw failure('SOCIAL_DISABLED');
  // While dry run is off, a simulation could be mistaken for a real run.
  if (!flags.dryRun) throw failure('INVALID_TRANSITION');
}
async function guard(ctx: Context, row: PostRow, mode: MarketingExecutionMode) {
  requireMode(ctx, mode);
  const [content] = row.contentRecords;
  await requireApproval(ctx, { scopeId: ctx.scopeId, campaignId: row.id, campaignRevision: row.revision, contentId: content.id, contentRevision: content.revision });
  await requireReady(ctx, row, approvedText(row));
  const account = await lockAccount(ctx, content.socialAccountId!);
  // A synthetic or unverified account is never usable for a real publication.
  if (mode === 'LIVE' && (account.isSynthetic || accountState(account) !== 'CONNECTED')) throw failure('ACCOUNT_UNAVAILABLE');
  return { content, account };
}

// ---- Publishing contract, also for the queue worker of Phase 10 ----
// startPublication stores one delivery for the approved text and its account. Repeating it returns the same one.
export async function startPublication(ctx: Context, id: string, input: unknown, mode: MarketingExecutionMode) {
  const v = validateFields(version, input);
  requireMode(ctx, mode);
  const row = await postRow(ctx, id, true);
  checkVersion(row, v);
  const { content, account } = await guard(ctx, row, mode);
  const key = { scopeId: ctx.scopeId, mode, executionKey: mode + ':' + content.id + ':' + account.id };
  await ctx.tx.marketingDelivery.createMany({ skipDuplicates: true, data: [{ ...key, channel: content.channel, campaignId: id, contentId: content.id, socialAccountId: account.id }] });
  return (await ctx.tx.marketingDelivery.findUniqueOrThrow({ where: { scopeId_mode_executionKey: key }, select: { id: true } })).id;
}

type Step = { kind: 'FACEBOOK' | 'CONTAINER' | 'STATUS' | 'PUBLISH'; id: string; mode: MarketingExecutionMode; actorId: string; scopeId: string; account: Account;
  post: Post; objectKey: string | null; containerId: string | null };

// Checks everything again and decides the next step under a lock. publishStartedAt is stored before the publishing
// request leaves, and while it is set no caller can take that step again.
async function take(ctx: Context, id: string, processed = false): Promise<Step | null> {
  const found = await ctx.tx.marketingDelivery.findFirst({ where: { scopeId: ctx.scopeId, id, channel: { not: 'EMAIL' } }, select: { campaignId: true, contentId: true, mode: true } });
  if (!found) throw failure('NOT_FOUND');
  requireMode(ctx, found.mode);
  const row = await postRow(ctx, found.campaignId, true);
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingDelivery" WHERE id = ${id} FOR UPDATE`;
  const d = await ctx.tx.marketingDelivery.findUniqueOrThrow({ where: { id } });
  if (!['PENDING','PROCESSING'].includes(d.status) || d.completedAt || d.publishStartedAt) return null;
  const now = new Date(Math.max(Date.now(), d.lastAttemptAt?.getTime() ?? 0));
  if (d.containerExpiresAt && d.containerExpiresAt <= now) { await finish(ctx, d, { status: 'FAILED', errorCode: 'CONTAINER_EXPIRED' }); return null; }
  // Another request is preparing the picture. After its time limit the step may be repeated, because an unused container is not a post.
  if (d.status === 'PROCESSING' && !d.containerId && now.getTime() - d.lastAttemptAt!.getTime() < answerTimeout) return null;
  const { content, account } = await guard(ctx, row, d.mode);
  if (content.id !== d.contentId || account.id !== d.socialAccountId) throw failure('STALE_REVISION');
  const platform = d.channel as Platform;
  const kind = platform === 'FACEBOOK' ? 'FACEBOOK' : !d.containerId ? 'CONTAINER' : processed ? 'PUBLISH' : 'STATUS';
  const token = d.mode === 'LIVE' ? await readCredential(ctx, account) : 'mock-token';
  if (kind !== 'STATUS') await ctx.tx.marketingDelivery.update({ where: { id }, data: { status: 'PROCESSING', lastAttemptAt: now, nextRetryAt: null,
    ...(kind === 'PUBLISH' ? {} : { attemptCount: d.attemptCount + 1 }), ...(kind === 'CONTAINER' ? {} : { publishStartedAt: now }) } });
  if (d.status === 'PENDING') await recordSocial(ctx, 'MarketingDelivery', id, d.mode === 'LIVE' ? 'SOCIAL_PUBLISH_STARTED' : 'SOCIAL_DRY_RUN_STARTED');
  return { kind, id, mode: d.mode, actorId: ctx.actorId, scopeId: ctx.scopeId, containerId: d.containerId, objectKey: content.media?.objectKey ?? null,
    account: { platform, id: account.providerAccountId, token }, post: { deliveryId: id, caption: approvedText(row), imageUrl: null, altText: content.media?.altText ?? null } };
}

type Target = { id: string; mode: MarketingExecutionMode; lastAttemptAt: Date | null };
async function finish(ctx: { tx: Prisma.TransactionClient; scopeId: string; actorId: string | null }, d: Target, data: { status?: 'FAILED' | 'PUBLISHED' | 'UNCERTAIN'; errorCode?: string | null; providerId?: string | null }) {
  const completedAt = data.status === 'UNCERTAIN' ? null : new Date(Math.max(Date.now(), d.lastAttemptAt?.getTime() ?? 0));
  await ctx.tx.marketingDelivery.update({ where: { id: d.id }, data: { ...data, completedAt } });
  const live = { FAILED: 'SOCIAL_PUBLISH_FAILED', PUBLISHED: 'SOCIAL_PUBLISHED', UNCERTAIN: 'SOCIAL_PUBLISH_UNCERTAIN' } as const;
  await recordSocial(ctx, 'MarketingDelivery', d.id, d.mode === 'LIVE' ? live[data.status ?? 'PUBLISHED'] : data.status === 'FAILED' ? 'SOCIAL_DRY_RUN_FAILED' : 'SOCIAL_DRY_RUN_PASSED');
}
// Stores an answer. It repeats after a database conflict, because an answer that is lost here leaves an unclear state.
const settle = (step: Step, write: (ctx: { tx: Prisma.TransactionClient; scopeId: string; actorId: string }, d: Target) => Promise<unknown>) => serializable(async tx => {
  await tx.$queryRaw`SELECT id FROM "MarketingDelivery" WHERE id = ${step.id} FOR UPDATE`;
  const d = await tx.marketingDelivery.findFirst({ where: { id: step.id, status: 'PROCESSING', completedAt: null } });
  if (d) await write({ tx, scopeId: step.scopeId, actorId: step.actorId }, d);
});
const refuse = (step: Step, { outcome, code }: Refusal) => settle(step, async (ctx, d) => {
  // The database allows no provider state on a simulation, so a simulated unclear answer is stored as a failure with its reason.
  if (step.mode === 'DRY_RUN') return finish(ctx, d, { status: 'FAILED', errorCode: outcome === 'UNCERTAIN' ? 'UNCERTAIN' : code });
  await finish(ctx, d, { status: outcome === 'UNCERTAIN' ? 'UNCERTAIN' : 'FAILED', errorCode: code });
  if (code === 'INVALID_AUTHORIZATION') await ctx.tx.marketingSocialAccount.updateMany({ where: { scopeId: step.scopeId, platform: step.account.platform,
    providerAccountId: step.account.id, status: 'CONNECTED' }, data: { status: 'EXPIRED' } });
});
const succeed = (step: Step, providerId: string) => settle(step, (ctx, d) => finish(ctx, d, step.mode === 'LIVE' ? { status: 'PUBLISHED', providerId } : {}));
const asked = async <T>(work: Promise<T>, otherwise: T) => { try { return await work; } catch { return otherwise; } };

// Goes as far as possible without waiting. A picture that is still being processed is continued by a later call.
export async function advance(run: Run, id: string, provider: SocialProvider) {
  for (let processed = false, i = 0; i < 3; i++) {
    const step = await run(async ctx => {
      const next = await take(ctx, id, processed);
      if (next && (next.mode === 'LIVE') !== (provider.name === 'META')) throw failure('LIVE_DISABLED');
      return next;
    });
    if (!step) return;
    const { account, post } = step;
    const unclear: Refusal = { outcome: 'UNCERTAIN', code: 'NO_RESPONSE' };
    if (step.mode === 'LIVE' && step.objectKey && ['FACEBOOK','CONTAINER'].includes(step.kind)) {
      // Valid for one hour. The provider reads the picture while it answers this request.
      post.imageUrl = await asked(signedFileUrl(step.objectKey), null);
      if (!post.imageUrl) return refuse(step, { outcome: 'REJECTED', code: 'STORAGE_UNAVAILABLE' });
    }
    if (step.kind === 'FACEBOOK' || step.kind === 'PUBLISH') {
      const result = await asked(step.kind === 'FACEBOOK' ? provider.publishFacebook(account, post) : provider.publishContainer(account, step.containerId!), unclear);
      return result.outcome === 'PUBLISHED' ? succeed(step, result.id) : refuse(step, result);
    }
    if (step.kind === 'CONTAINER') {
      const result = await asked(provider.createContainer(account, post), { outcome: 'REJECTED', code: 'TRANSIENT' } as const);
      if (result.outcome !== 'CREATED') return refuse(step, result);
      await settle(step, (ctx, d) => ctx.tx.marketingDelivery.update({ where: { id: d.id }, data: { containerId: result.id, containerExpiresAt: new Date(Date.now() + containerLife) } }));
      continue;
    }
    const state = await asked(provider.containerState(account, step.containerId!), 'UNKNOWN' as const);
    if (state === 'ERROR') return refuse(step, { outcome: 'REJECTED', code: 'UNSUPPORTED_MEDIA' });
    if (state === 'EXPIRED') return refuse(step, { outcome: 'REJECTED', code: 'CONTAINER_EXPIRED' });
    // Published without a request from here: the result is real, but its number is unknown.
    if (state === 'PUBLISHED') return refuse(step, { outcome: 'UNCERTAIN', code: 'NO_POST_ID' });
    if (state !== 'FINISHED') return;
    processed = true;
  }
}

// Asks what became of an unclear publication and never publishes. Only Instagram documents a way to ask:
// a published container proves success, an expired one proves that nothing was published. Otherwise a person decides.
export async function reconcile(run: Run, id: string, provider: SocialProvider) {
  const step = await run(async ctx => {
    requireMode(ctx, 'LIVE');
    await ctx.tx.$queryRaw`SELECT id FROM "MarketingDelivery" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
    const d = await ctx.tx.marketingDelivery.findFirst({ where: { scopeId: ctx.scopeId, id, mode: 'LIVE', channel: { not: 'EMAIL' } } });
    if (!d) throw failure('NOT_FOUND');
    if (publicationState(d) !== 'UNCERTAIN') return null;
    if (d.status === 'PROCESSING') await finish(ctx, d, { status: 'UNCERTAIN', errorCode: 'NO_RESPONSE' });
    if (!d.containerId) return null;
    const account = await lockAccount(ctx, d.socialAccountId!);
    return { containerId: d.containerId, actorId: ctx.actorId, scopeId: ctx.scopeId, account: { platform: d.channel as Platform, id: account.providerAccountId, token: await readCredential(ctx, account) } };
  });
  if (!step) return;
  const state = await asked(provider.containerState(step.account, step.containerId), 'UNKNOWN' as const);
  if (state !== 'PUBLISHED' && state !== 'EXPIRED') return;
  await serializable(async tx => {
    await tx.$queryRaw`SELECT id FROM "MarketingDelivery" WHERE id = ${id} FOR UPDATE`;
    const d = await tx.marketingDelivery.findFirst({ where: { id, status: 'UNCERTAIN' } });
    if (d) await finish({ tx, scopeId: step.scopeId, actorId: step.actorId }, d, state === 'PUBLISHED' ? { status: 'PUBLISHED', errorCode: null } : { status: 'FAILED', errorCode: 'CONTAINER_EXPIRED' });
  });
}

const simulation = version.extend({ simulate: z.enum(simulations).default('SUCCESS') }).strict();
// The mode is not a parameter. The choice only selects which answer the synthetic provider gives.
export async function dryRunPost(run: Run, id: string, input: unknown) {
  const { simulate, ...v } = validateFields(simulation, input);
  await advance(run, await run(ctx => startPublication(ctx, id, v, 'DRY_RUN')), new MockSocialProvider(simulate));
  return run(async ctx => ({ simulated: true as const, provider: 'MOCK' as const, post: await getPost(ctx, id) }));
}

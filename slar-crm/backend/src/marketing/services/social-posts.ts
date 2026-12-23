import { MarketingExecutionMode, Prisma } from '@prisma/client';
import { z } from 'zod';
import { failure } from '../utils/errors';
import { date, pageNumber, scopeKey, search, text, uuid, validateFields } from '../validation/common';
import { Context } from './access';
import { submit } from './approvals';
import { recordSocial } from './audit';
import { checkVersion, getDiscount, nextTime, version } from './discounts';
import { ownValues, requireLinks, stageOf, stages, stageWhere } from './emails';
import { accountState, lacking, presentAccount, withCredential } from './social-accounts';
import { imageProblems } from './social-image';
import { getMedia, presentMedia } from './social-media';
import { iso } from './calendar';
import { requireOccurrence } from './occurrences';
import { closeSchedules } from './schedule-state';
import { checkPlaceholders, renderTemplate, variableNames } from './template-renderer';
import { contentFields, recordValues, synthetic, templateLanguages } from './templates';

const platforms = ['FACEBOOK','INSTAGRAM'] as const;
type Platform = typeof platforms[number];
type Language = typeof templateLanguages[number];
export const postQuery = z.object({ scopeId: scopeKey, page: pageNumber, search: search.optional(), stage: z.enum(stages).optional(), platform: z.enum(platforms).optional() }).strict();
const link = uuid.nullable().default(null);
const postFields = z.object({ name: text(120), description: text(1000).nullable().default(null), platform: z.enum(platforms), accountId: link, language: z.enum(templateLanguages),
  caption: z.string(), hashtags: z.array(z.string()).default([]), callToAction: text(300).nullable().default(null), eventId: link,
  eventOccurrenceOn: date.nullable().default(null), promotionId: link, mediaId: link }).strict();
type Fields = z.output<typeof postFields>;

const social = { channel: { in: [...platforms] } };
const approvals = { orderBy: { submittedAt: 'desc' as const }, take: 1, select: { id: true, status: true, comments: true, submittedAt: true, reviewedAt: true } };
const include = { approvalRecords: approvals, event: { select: { id: true, name: true, status: true } }, promotion: { select: { id: true, name: true, code: true } },
  contentRecords: { where: social, orderBy: { revision: 'desc' as const }, take: 1, include: { approvalRecords: approvals, media: true, socialAccount: { include: withCredential }, deliveryRecords: true } },
} satisfies Prisma.MarketingCampaignInclude;
export type PostRow = Prisma.MarketingCampaignGetPayload<{ include: typeof include }>;
type Delivery = PostRow['contentRecords'][number]['deliveryRecords'][number];

// A publishing request without a stored answer after this time will not get one any more.
export const answerTimeout = 2 * 60000;
export function publicationState(d: Pick<Delivery, 'mode' | 'status' | 'completedAt' | 'publishStartedAt'>) {
  if (d.status !== 'PROCESSING') return d.status;
  if (d.mode === 'DRY_RUN') return d.completedAt ? 'DRY_RUN_PASSED' as const : 'PROCESSING' as const;
  return d.publishStartedAt && d.publishStartedAt.getTime() < Date.now() - answerTimeout ? 'UNCERTAIN' as const : 'PROCESSING' as const;
}
function presentDelivery(d: Delivery | undefined) {
  // The documented address of a Page post follows from its number. Instagram returns no address, so none is shown.
  return d ? { state: publicationState(d), code: d.errorCode, at: d.completedAt ?? d.updatedAt, prepared: !!d.containerId,
    url: d.mode === 'LIVE' && d.status === 'PUBLISHED' && d.channel === 'FACEBOOK' && d.providerId ? 'https://www.facebook.com/' + d.providerId : null } : null;
}
export function presentPost(row: PostRow) {
  const [c] = row.contentRecords;
  const of = (mode: MarketingExecutionMode) => presentDelivery(c.deliveryRecords.find(d => d.mode === mode));
  return { id: row.id, scopeId: row.scopeId, name: row.name, description: row.description, stage: stageOf(row), revision: row.revision, createdBy: row.createdBy,
    createdAt: row.createdAt, updatedAt: row.updatedAt, cancellationReason: row.cancellationReason, event: row.event,
    eventOccurrenceOn: row.eventOccurrenceOn && iso(row.eventOccurrenceOn), promotion: row.promotion,
    platform: c.channel as Platform, account: c.socialAccount && presentAccount(c.socialAccount), media: c.media && presentMedia(c.media),
    content: { id: c.id, revision: c.revision, language: c.language as Language, caption: c.caption ?? '', hashtags: c.hashtags, callToAction: c.callToAction },
    approvals: { campaign: row.approvalRecords[0] ?? null, content: c.approvalRecords[0] ?? null }, dryRun: of('DRY_RUN'), live: of('LIVE') };
}

export async function postRow(ctx: Context, id: string, lock = false) {
  if (lock) await ctx.tx.$queryRaw`SELECT id FROM "MarketingCampaign" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
  const row = await ctx.tx.marketingCampaign.findFirst({ where: { scopeId: ctx.scopeId, id }, include });
  if (!row?.contentRecords.length) throw failure('NOT_FOUND');
  return row;
}
export const getPost = async (ctx: Context, id: string) => presentPost(await postRow(ctx, id));
export async function listPosts(ctx: Context, q: z.output<typeof postQuery>) {
  const contains = q.search?.replace(/[\\%_]/g, '\\$&');
  const channel = q.platform ? { channel: q.platform } : social;
  const where: Prisma.MarketingCampaignWhereInput = { AND: [{ scopeId: ctx.scopeId, contentRecords: { some: channel } }, q.stage ? stageWhere(channel, q.stage) : {},
    contains ? { OR: [{ name: { contains, mode: 'insensitive' } }, { description: { contains, mode: 'insensitive' } }] } : {}] };
  const total = await ctx.tx.marketingCampaign.count({ where });
  const rows = await ctx.tx.marketingCampaign.findMany({ where, include, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: (q.page - 1) * 20, take: 20 });
  return { total, page: q.page, items: rows.map(presentPost) };
}

// Every selected record is looked up inside the caller's scope. The text uses the rules of the template library.
async function prepare(ctx: Context, v: Fields) {
  const { platform, language, accountId, mediaId, eventId, promotionId, name, description } = v;
  const { body, hashtags } = validateFields(contentFields, { channel: platform, language, category: 'CUSTOM_CONTENT', body: v.caption, hashtags: v.hashtags });
  const { names, problem } = checkPlaceholders(v.callToAction ?? '');
  if (problem || names.includes('customerName')) throw failure('INVALID_REQUEST', 'callToAction: ' + (problem ?? 'EMAIL_ONLY_VARIABLE'));
  await requireLinks(ctx, v, false);
  if (accountId && !await ctx.tx.marketingSocialAccount.count({ where: { scopeId: ctx.scopeId, id: accountId, platform } })) throw failure('NOT_FOUND');
  if (mediaId) await getMedia(ctx, mediaId);
  return { campaign: { name, description, eventId, eventOccurrenceOn: await requireOccurrence(ctx, v), promotionId },
    content: { channel: platform, language, caption: body, hashtags, callToAction: v.callToAction, socialAccountId: accountId, mediaId } };
}
async function insert(ctx: Context, v: Awaited<ReturnType<typeof prepare>>) {
  const row = await ctx.tx.marketingCampaign.create({ data: { ...v.campaign, scopeId: ctx.scopeId, createdBy: ctx.actorId } });
  await ctx.tx.marketingContent.create({ data: { ...v.content, scopeId: ctx.scopeId, campaignId: row.id, createdBy: ctx.actorId } });
  await recordSocial(ctx, 'MarketingCampaign', row.id, 'SOCIAL_POST_CREATED');
  return getPost(ctx, row.id);
}
export const createPost = async (ctx: Context, input: unknown) => insert(ctx, await prepare(ctx, validateFields(postFields, input)));

function requireDraft(row: PostRow) { if (stageOf(row) !== 'DRAFT') throw failure('INVALID_TRANSITION'); }
export async function editPost(ctx: Context, id: string, input: unknown) {
  const { post, ...v } = validateFields(version.extend({ post: postFields }).strict(), input);
  const data = await prepare(ctx, post);
  const row = await postRow(ctx, id, true);
  checkVersion(row, v);
  requireDraft(row);
  const [content] = row.contentRecords;
  await ctx.tx.marketingCampaign.update({ where: { id }, data: { ...data.campaign, revision: row.revision + 1, updatedAt: nextTime(row) } });
  await ctx.tx.marketingContent.update({ where: { id: content.id }, data: { ...data.content, revision: content.revision + 1, updatedAt: nextTime(content) } });
  await recordSocial(ctx, 'MarketingCampaign', id, 'SOCIAL_POST_EDITED');
  return getPost(ctx, id);
}
// A submitted revision never changes. A different text, picture or destination starts as a copy and needs its own approval.
export async function duplicatePost(ctx: Context, id: string, input: unknown) {
  const { name } = validateFields(z.object({ name: text(120) }).strict(), input);
  const row = await postRow(ctx, id);
  const [c] = row.contentRecords;
  let { promotionId } = row;
  if (promotionId) {
    const offer = await getDiscount(ctx, promotionId);
    if (offer.effectiveStatus === 'EXPIRED' || offer.status === 'ARCHIVED') promotionId = null;
  }
  const archived = row.event?.status === 'ARCHIVED';
  // A date that is over is not carried into a new post.
  const over = !row.eventOccurrenceOn || row.eventOccurrenceOn.getTime() < Date.now() - 86400000;
  return insert(ctx, { campaign: { name, description: row.description, eventId: archived ? null : row.eventId, eventOccurrenceOn: archived || over ? null : row.eventOccurrenceOn, promotionId },
    content: { channel: c.channel as Platform, language: c.language as Language, caption: c.caption ?? '', hashtags: c.hashtags, callToAction: c.callToAction,
      socialAccountId: c.socialAccountId, mediaId: c.mediaId } });
}

// Fills in the variables of a draft. Submission stores the result, so the reviewer sees and approves the exact words.
async function filled(ctx: Context, row: PostRow, samples = false) {
  const [c] = row.contentRecords;
  if (stageOf(row) !== 'DRAFT') return { caption: c.caption ?? '', callToAction: c.callToAction, missing: [] as string[], warnings: [] as string[] };
  const language = c.language as Language;
  const { known, warnings } = await recordValues(ctx, row, language);
  const real = Object.fromEntries(Object.entries({ ...await ownValues(ctx), ...known }).filter(([, value]) => value));
  const render = (body: string, values: typeof real) => renderTemplate({ channel: 'FACEBOOK', subject: null, body, textBody: null, ctaText: null, ctaUrl: null, hashtags: [] }, values);
  const parts = [c.caption ?? '', c.callToAction ?? ''];
  const [caption, action] = parts.map(part => render(part, samples ? { ...synthetic[language], ...real } : real).caption ?? '');
  const missing = variableNames.filter(name => parts.some(part => (render(part, real).missing as string[]).includes(name)));
  return { caption, callToAction: action || null, missing: missing as string[], warnings };
}
const compose = (v: { caption: string; callToAction: string | null }, hashtags: string[]) => [v.caption, v.callToAction, hashtags.join(' ')].filter(Boolean).join('\n\n');
function captionProblems(caption: string, platform: Platform) {
  if (platform === 'FACEBOOK') return caption.length > 5000 ? ['TOO_LONG'] : [];
  const count = (pattern: RegExp) => (caption.match(pattern) ?? []).length;
  return [...(caption.length > 2200 ? ['TOO_LONG'] : []), ...(count(/#[\p{L}\p{M}\p{N}_]+/gu) > 30 ? ['TOO_MANY_HASHTAGS'] : []),
    ...(count(/(?<![\p{L}\p{N}_.])@[\w.]+/gu) > 20 ? ['TOO_MANY_MENTIONS'] : [])];
}

export async function previewPost(ctx: Context, id: string) {
  const row = await postRow(ctx, id);
  const [c] = row.contentRecords;
  const v = await filled(ctx, row);
  const shown = v.missing.length ? await filled(ctx, row, true) : v;
  const platform = c.channel as Platform;
  return { platform, caption: compose(shown, c.hashtags), sampled: v.missing, warnings: v.warnings,
    problems: { caption: captionProblems(compose(v, c.hashtags), platform), image: c.media ? imageProblems(c.media, platform) : platform === 'INSTAGRAM' ? ['REQUIRED'] : [],
      account: !c.socialAccount ? ['REQUIRED'] : ['CONNECTED','MOCK_CONNECTED'].includes(accountState(c.socialAccount)) ? lacking(c.socialAccount) : ['NOT_CONNECTED'] },
    media: c.media && presentMedia(c.media), account: c.socialAccount && { displayName: c.socialAccount.displayName, synthetic: c.socialAccount.isSynthetic } };
}

// Conditions that approval alone does not cover. Checked at submission and again before each publishing step.
export async function requireReady(ctx: Context, row: PostRow, caption: string) {
  const [c] = row.contentRecords;
  const platform = c.channel as Platform;
  await requireLinks(ctx, row, true);
  if (!c.socialAccount) throw failure('INVALID_REQUEST', 'accountId: REQUIRED');
  if (!['CONNECTED','MOCK_CONNECTED'].includes(accountState(c.socialAccount)) || lacking(c.socialAccount).length) throw failure('ACCOUNT_UNAVAILABLE');
  if (platform === 'INSTAGRAM' && !c.media) throw failure('INVALID_REQUEST', 'mediaId: REQUIRED');
  const [image] = c.media ? imageProblems(c.media, platform) : [];
  if (image) throw failure('INVALID_REQUEST', 'mediaId: ' + image);
  const [problem] = captionProblems(caption, platform);
  if (problem) throw failure('INVALID_REQUEST', 'caption: ' + problem);
}
export const approvedText = (row: PostRow) => { const [c] = row.contentRecords; return compose({ caption: c.caption ?? '', callToAction: c.callToAction }, c.hashtags); };

export async function submitPost(ctx: Context, id: string, input: unknown) {
  const v = validateFields(version, input);
  const row = await postRow(ctx, id, true);
  checkVersion(row, v);
  requireDraft(row);
  const [content] = row.contentRecords;
  const { missing, caption, callToAction } = await filled(ctx, row);
  if (missing.length) throw failure('INVALID_REQUEST', 'caption: MISSING_VALUE');
  await requireReady(ctx, row, compose({ caption, callToAction }, content.hashtags));
  let final: { revision: number; updatedAt: Date } = content;
  if (caption !== content.caption || callToAction !== content.callToAction) final = await ctx.tx.marketingContent.update({ where: { id: content.id },
    data: { caption, callToAction, revision: content.revision + 1, updatedAt: nextTime(content) } });
  await submit(ctx, { target: 'campaign', targetId: id, revision: row.revision, updatedAt: row.updatedAt.toISOString() });
  await submit(ctx, { target: 'content', targetId: content.id, revision: final.revision, updatedAt: final.updatedAt.toISOString() });
  await recordSocial(ctx, 'MarketingCampaign', id, 'SOCIAL_POST_SUBMITTED');
  return getPost(ctx, id);
}

export async function cancelPost(ctx: Context, id: string, input: unknown) {
  const { reason, ...v } = validateFields(version.extend({ reason: text(500) }).strict(), input);
  const row = await postRow(ctx, id, true);
  checkVersion(row, v);
  if (!['DRAFT','PENDING_APPROVAL','APPROVED'].includes(row.status)) throw failure('INVALID_TRANSITION');
  const now = nextTime(row);
  await ctx.tx.marketingCampaign.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: ctx.actorId, cancellationReason: reason, updatedAt: now } });
  await ctx.tx.marketingApproval.updateMany({ where: { scopeId: ctx.scopeId, status: 'PENDING', OR: [{ campaignId: id }, { contentId: { in: row.contentRecords.map(c => c.id) } }] },
    data: { status: 'CANCELLED' } });
  // A publishing request that already left cannot be called back, so its delivery keeps its own state.
  await ctx.tx.marketingDelivery.updateMany({ where: { scopeId: ctx.scopeId, campaignId: id, OR: [{ status: { in: ['PENDING','QUEUED'] } },
    { status: 'PROCESSING', completedAt: null, publishStartedAt: null }] }, data: { status: 'CANCELLED', errorCode: 'CAMPAIGN_CANCELLED', completedAt: now } });
  await closeSchedules(ctx, id, reason);
  await recordSocial(ctx, 'MarketingCampaign', id, 'SOCIAL_POST_CANCELLED');
  return getPost(ctx, id);
}

export async function postMetrics(ctx: Context) {
  const { scopeId } = ctx;
  const count = (stage: typeof stages[number]) => ctx.tx.marketingCampaign.count({ where: { AND: [{ scopeId, contentRecords: { some: social } }, stageWhere(social, stage)] } });
  const rows = await ctx.tx.marketingDelivery.findMany({ where: { scopeId, ...social }, select: { mode: true, status: true, completedAt: true, publishStartedAt: true } });
  const states = (mode: MarketingExecutionMode, state?: string) => rows.filter(r => r.mode === mode && (!state || publicationState(r) === state)).length;
  return { drafts: await count('DRAFT'), pending: await count('PENDING_APPROVAL'), approved: await count('APPROVED'),
    // Simulations are never part of the real numbers.
    dryRun: { attempts: states('DRY_RUN'), passed: states('DRY_RUN', 'DRY_RUN_PASSED'), failed: states('DRY_RUN', 'FAILED') },
    live: { published: states('LIVE', 'PUBLISHED'), failed: states('LIVE', 'FAILED'), uncertain: states('LIVE', 'UNCERTAIN') } };
}

import { MarketingDelivery, MarketingExecutionMode, Prisma } from '@prisma/client';
import { z } from 'zod';
import { emailConfig, liveBlockers } from '../config/email';
import { marketingFlags } from '../config/feature-flags';
import { date, email, pageNumber, scopeKey, search, text, uuid, validateFields } from '../validation/common';
import { failure } from '../utils/errors';
import { Context, requireScope } from './access';
import { requireApproval } from './approval-guard';
import { submit } from './approvals';
import { currentOutcomes, mask, recipientSnapshots, resolveAudience } from './audiences';
import { recordEmail, recordSystem } from './audit';
import { checkVersion, getDiscount, nextTime, version } from './discounts';
import { EmailMessage, EmailOutcome, EmailProvider, MockEmailProvider } from './email-provider';
import { findEvent } from './events';
import { iso } from './calendar';
import { requireOccurrence } from './occurrences';
import { closeSchedules } from './schedule-state';
import { liveKeyPrefix } from './provider-events';
import { escapeHtml, renderTemplate, Values } from './template-renderer';
import { contentFields, getTemplate, recordValues, synthetic, templateLanguages } from './templates';
import { unsubscribeToken } from './unsubscribe';

export const stages = ['DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','CANCELLED'] as const;
export const emailQuery = z.object({ scopeId: scopeKey, page: pageNumber, search: search.optional(), stage: z.enum(stages).optional() }).strict();
export const recipientQuery = z.object({ scopeId: scopeKey, page: pageNumber }).strict();
export const previewQuery = z.object({ scopeId: scopeKey, recipientId: uuid.optional() }).strict();

const link = uuid.nullable().default(null);
const details = { name: text(120), description: text(1000).nullable().default(null), eventId: link, eventOccurrenceOn: date.nullable().default(null), promotionId: link, audienceId: link };
const written = z.object({ language: z.enum(templateLanguages), subject: z.string(), body: z.string(), textBody: z.string().nullable().default(null) }).strict();
// Content is either written here or copied from a template. The copy never follows later template changes.
const campaignFields = z.object({ ...details, templateId: uuid.optional(), content: written.optional() }).strict();
type Fields = z.output<typeof campaignFields>;
type Language = typeof templateLanguages[number];

const approvals = { orderBy: { submittedAt: 'desc' as const }, take: 1,
  select: { id: true, status: true, comments: true, submittedAt: true, reviewedAt: true } };
const include = { approvalRecords: approvals, audience: { select: { id: true, name: true, updatedAt: true } },
  event: { select: { id: true, name: true, status: true } }, promotion: { select: { id: true, name: true, code: true } },
  contentRecords: { where: { channel: 'EMAIL' as const }, orderBy: { revision: 'desc' as const }, take: 1, include: { approvalRecords: approvals } },
  _count: { select: { recipientRecords: true, deliveryRecords: { where: { mode: 'DRY_RUN' as const, status: { not: 'PENDING' as const } } } } },
} satisfies Prisma.MarketingCampaignInclude;
type Row = Prisma.MarketingCampaignGetPayload<{ include: typeof include }>;

type Staged = { status: string; cancelledAt: Date | null; approvalRecords: { status: string }[]; contentRecords: { status: string; approvalRecords: { status: string }[] }[] };
export function stageOf(row: Staged): typeof stages[number] {
  const [content] = row.contentRecords;
  const decisions = [row.approvalRecords[0]?.status, content.approvalRecords[0]?.status];
  if (row.status === 'CANCELLED' || row.cancelledAt) return 'CANCELLED';
  if (decisions.includes('REJECTED')) return 'REJECTED';
  if (decisions.every(d => d === undefined)) return 'DRAFT';
  return row.status === 'APPROVED' && content.status === 'APPROVED' ? 'APPROVED' : 'PENDING_APPROVAL';
}
function present(row: Row) {
  const [content] = row.contentRecords;
  return { id: row.id, scopeId: row.scopeId, name: row.name, description: row.description, stage: stageOf(row), revision: row.revision,
    updatedAt: row.updatedAt, createdAt: row.createdAt, createdBy: row.createdBy, cancellationReason: row.cancellationReason,
    audience: row.audience && { id: row.audience.id, name: row.audience.name }, event: row.event,
    eventOccurrenceOn: row.eventOccurrenceOn && iso(row.eventOccurrenceOn), promotion: row.promotion,
    content: { id: content.id, revision: content.revision, language: content.language, subject: content.subject ?? '', body: content.htmlBody ?? '',
      textBody: content.textBody },
    approvals: { campaign: row.approvalRecords[0] ?? null, content: content.approvalRecords[0] ?? null },
    recipients: row._count.recipientRecords, dryRunRecipients: row._count.deliveryRecords };
}
async function campaign(ctx: Context, id: string, lock = false) {
  if (lock) await ctx.tx.$queryRaw`SELECT id FROM "MarketingCampaign" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
  const row = await ctx.tx.marketingCampaign.findFirst({ where: { scopeId: ctx.scopeId, id }, include });
  // A campaign for another channel is not an email campaign.
  if (!row?.contentRecords.length) throw failure('NOT_FOUND');
  return row;
}
export async function getEmail(ctx: Context, id: string) {
  const row = await campaign(ctx, id);
  const emails = await ctx.tx.marketingRecipient.findMany({ where: { scopeId: ctx.scopeId, campaignId: id }, select: { email: true } });
  const current = await currentOutcomes(ctx, emails.map(r => r.email));
  const eligible = current.filter(v => v === 'ELIGIBLE').length;
  return { ...present(row), eligibleNow: eligible, excludedNow: current.length - eligible, deliveries: await deliveryCounts(ctx, id) };
}

export async function listEmails(ctx: Context, q: z.output<typeof emailQuery>) {
  await requireScope(ctx, q.scopeId);
  const contains = q.search?.replace(/[\\%_]/g, '\\$&');
  const mail = { channel: 'EMAIL' as const };
  const where: Prisma.MarketingCampaignWhereInput = { AND: [{ scopeId: ctx.scopeId, contentRecords: { some: mail } }, q.stage ? stageWhere(mail, q.stage) : {},
    contains ? { OR: [{ name: { contains, mode: 'insensitive' } }, { description: { contains, mode: 'insensitive' } }] } : {}] };
  const total = await ctx.tx.marketingCampaign.count({ where });
  const rows = await ctx.tx.marketingCampaign.findMany({ where, include, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: (q.page - 1) * 20, take: 20 });
  return { total, page: q.page, items: rows.map(present) };
}
export function stageWhere(mail: Prisma.MarketingContentWhereInput, stage: typeof stages[number]): Prisma.MarketingCampaignWhereInput {
  const rejected: Prisma.MarketingCampaignWhereInput = { OR: [{ approvalRecords: { some: { status: 'REJECTED' } } },
    { contentRecords: { some: { ...mail, approvalRecords: { some: { status: 'REJECTED' } } } } }] };
  const active: Prisma.MarketingCampaignWhereInput = { status: { not: 'CANCELLED' } };
  const submitted: Prisma.MarketingCampaignWhereInput = { OR: [{ approvalRecords: { some: {} } }, { contentRecords: { some: { ...mail, approvalRecords: { some: {} } } } }] };
  const approved: Prisma.MarketingCampaignWhereInput = { status: 'APPROVED', contentRecords: { some: { ...mail, status: 'APPROVED' } } };
  return ({ CANCELLED: { status: 'CANCELLED' }, REJECTED: { AND: [active, rejected] },
    DRAFT: { AND: [active, { NOT: submitted }] }, APPROVED: approved, PENDING_APPROVAL: { AND: [active, submitted, { NOT: rejected }, { NOT: approved }] } } satisfies Record<typeof stages[number], Prisma.MarketingCampaignWhereInput>)[stage];
}

// Every linked record is looked up inside the caller's scope.
async function associations(ctx: Context, v: { eventId: string | null; promotionId: string | null; audienceId: string | null }, final: boolean) {
  if (v.audienceId) {
    if (!await ctx.tx.marketingAudience.count({ where: { scopeId: ctx.scopeId, id: v.audienceId } })) throw failure('NOT_FOUND');
  } else if (final) throw failure('INVALID_REQUEST', 'audienceId: REQUIRED');
  await requireLinks(ctx, v, final);
}
export async function requireLinks(ctx: Context, v: { eventId: string | null; promotionId: string | null }, final: boolean) {
  if (v.eventId) {
    const event = await findEvent(ctx, ctx.scopeId, v.eventId);
    if (event.status === 'ARCHIVED') throw failure('INVALID_TRANSITION');
    // An unverified date may be drafted with, but never approved or executed.
    if (final && event.status !== 'VERIFIED') throw failure('EVENT_UNVERIFIED');
  }
  if (v.promotionId) {
    const offer = await getDiscount(ctx, v.promotionId);
    if (!['APPROVED','ACTIVE'].includes(offer.status) || offer.approval?.status !== 'APPROVED' || offer.approval.revision !== offer.revision)
      throw failure('APPROVAL_REQUIRED');
    if (Date.parse(offer.expiresAt) <= Date.now()) throw failure('PROMOTION_EXPIRED');
  }
}

async function contentOf(ctx: Context, v: Fields) {
  if (!v.templateId === !v.content) throw failure('INVALID_REQUEST', 'templateId: REQUIRED');
  let source = v.content;
  if (v.templateId) {
    const template = await getTemplate(ctx, v.templateId);
    if (template.channel !== 'EMAIL' || template.status !== 'ACTIVE') throw failure('INVALID_REQUEST', 'templateId: INVALID');
    const { ctaText, ctaUrl } = template;
    const action = ctaText && ctaUrl;
    source = { language: template.language as Language, subject: template.subject ?? '',
      body: template.body + (action ? '\n<p><a href="' + (ctaUrl.startsWith('{') ? ctaUrl : escapeHtml(ctaUrl)) + '">' + escapeHtml(ctaText) + '</a></p>' : ''),
      textBody: template.textBody && template.textBody + (action ? '\n\n' + ctaText + ': ' + ctaUrl : '') };
  }
  const { language, subject, body, textBody } = validateFields(contentFields, { ...source, channel: 'EMAIL', category: 'CUSTOM_CONTENT' });
  return { language, subject, htmlBody: body, textBody };
}
const linksOf = async (ctx: Context, v: Fields) => ({ name: v.name, description: v.description, eventId: v.eventId, eventOccurrenceOn: await requireOccurrence(ctx, v),
  promotionId: v.promotionId, audienceId: v.audienceId });

async function insert(ctx: Context, links: Awaited<ReturnType<typeof linksOf>>, content: Awaited<ReturnType<typeof contentOf>>) {
  const row = await ctx.tx.marketingCampaign.create({ data: { ...links, scopeId: ctx.scopeId, createdBy: ctx.actorId } });
  await ctx.tx.marketingContent.create({ data: { ...content, scopeId: ctx.scopeId, campaignId: row.id, channel: 'EMAIL', createdBy: ctx.actorId } });
  await recordEmail(ctx, row.id, 'EMAIL_CAMPAIGN_CREATED');
  return present(await campaign(ctx, row.id));
}
export async function createEmail(ctx: Context, input: unknown) {
  const v = validateFields(campaignFields, input);
  const links = await linksOf(ctx, v);
  await associations(ctx, links, false);
  return insert(ctx, links, await contentOf(ctx, v));
}

function requireDraft(row: Row) { if (stageOf(row) !== 'DRAFT') throw failure('INVALID_TRANSITION'); }
export async function editEmail(ctx: Context, id: string, input: unknown) {
  const { campaign: fields, ...v } = validateFields(version.extend({ campaign: campaignFields }).strict(), input);
  const links = await linksOf(ctx, fields);
  await associations(ctx, links, false);
  const row = await campaign(ctx, id, true);
  checkVersion(row, v);
  requireDraft(row);
  const data = await contentOf(ctx, fields);
  const [content] = row.contentRecords;
  // Recipients belong to the audience they were prepared from.
  if (links.audienceId !== row.audience?.id) await ctx.tx.marketingRecipient.deleteMany({ where: { scopeId: ctx.scopeId, campaignId: id } });
  await ctx.tx.marketingCampaign.update({ where: { id }, data: { ...links, revision: row.revision + 1, updatedAt: nextTime(row) } });
  await ctx.tx.marketingContent.update({ where: { id: content.id }, data: { ...data, revision: content.revision + 1, updatedAt: nextTime(content) } });
  await recordEmail(ctx, id, 'EMAIL_CAMPAIGN_EDITED');
  return present(await campaign(ctx, id));
}
// A submitted revision is immutable, so changes after a decision start from a copy without its recipients.
export async function duplicateEmail(ctx: Context, id: string, input: unknown) {
  const { name } = validateFields(z.object({ name: text(120) }).strict(), input);
  const row = await campaign(ctx, id);
  const [{ language, subject, htmlBody, textBody }] = row.contentRecords;
  const links = { name, description: row.description, eventId: row.eventId, eventOccurrenceOn: row.eventOccurrenceOn, promotionId: row.promotionId, audienceId: row.audienceId };
  if (links.promotionId) {
    const offer = await getDiscount(ctx, links.promotionId);
    if (offer.effectiveStatus === 'EXPIRED' || offer.status === 'ARCHIVED') links.promotionId = null;
  }
  if (row.event?.status === 'ARCHIVED') { links.eventId = null; links.eventOccurrenceOn = null; }
  // A date that is over is not carried into a new campaign.
  if (links.eventOccurrenceOn && links.eventOccurrenceOn.getTime() < Date.now() - 86400000) links.eventOccurrenceOn = null;
  return insert(ctx, links, { language: language as Language, subject, htmlBody: htmlBody ?? '', textBody });
}

export async function prepareRecipients(ctx: Context, id: string, input: unknown) {
  const v = validateFields(version, input);
  const row = await campaign(ctx, id, true);
  checkVersion(row, v);
  requireDraft(row);
  if (!row.audience) throw failure('INVALID_REQUEST', 'audienceId: REQUIRED');
  const resolved = resolveAudience(ctx, { audienceId: row.audience.id });
  const next = await recipientSnapshots(ctx, row.audience.id, id, resolved);
  const where = { scopeId: ctx.scopeId, campaignId: id };
  const old = await ctx.tx.marketingRecipient.findMany({ where });
  const key = (r: { email: string; displayName: string | null; consentId: string | null; rawLeadId?: string | null; leadId?: string | null; customerId?: string | null }) =>
    JSON.stringify([r.email, r.displayName, r.consentId, r.rawLeadId ?? null, r.leadId ?? null, r.customerId ?? null]);
  const before = new Set(old.map(key));
  // Repeating the step changes nothing unless the audience, its records or their consent changed.
  if (old.length !== next.length || next.some(r => !before.has(key(r))) || old.some(r => r.createdAt < row.audience!.updatedAt)) {
    const createdAt = new Date(Math.max(Date.now(), row.audience.updatedAt.getTime()));
    await ctx.tx.marketingRecipient.deleteMany({ where });
    for (let i = 0; i < next.length; i += 1000)
      await ctx.tx.marketingRecipient.createMany({ data: next.slice(i, i + 1000).map(r => ({ ...r, createdAt })) });
    await recordEmail(ctx, id, 'EMAIL_RECIPIENTS_PREPARED');
  }
  return { recipients: next.length, counts: (await resolved).counts };
}

// Conditions that approval alone does not cover. Checked at submission and again before each message.
export const emailReady = async (ctx: Context, id: string) => requireReady(ctx, await campaign(ctx, id));
async function requireReady(ctx: Context, row: Row) {
  await associations(ctx, row, true);
  const oldest = await ctx.tx.marketingRecipient.findFirst({ where: { scopeId: ctx.scopeId, campaignId: row.id }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } });
  if (!oldest || !row.audience || oldest.createdAt < row.audience.updatedAt) throw failure('RECIPIENTS_REQUIRED');
}

export async function submitEmail(ctx: Context, id: string, input: unknown) {
  const v = validateFields(version, input);
  const row = await campaign(ctx, id, true);
  checkVersion(row, v);
  requireDraft(row);
  await requireReady(ctx, row);
  const [content] = row.contentRecords;
  const { missing } = await compose(ctx, row, { displayName: 'x' }, null);
  if (missing.length) throw failure('INVALID_REQUEST', 'body: MISSING_VALUE');
  // The reviewer decides on both parts. Neither works without the other.
  await submit(ctx, { target: 'campaign', targetId: id, revision: row.revision, updatedAt: row.updatedAt.toISOString() });
  await submit(ctx, { target: 'content', targetId: content.id, revision: content.revision, updatedAt: content.updatedAt.toISOString() });
  return present(await campaign(ctx, id));
}

export async function cancelEmail(ctx: Context, id: string, input: unknown) {
  const { reason, ...v } = validateFields(version.extend({ reason: text(500) }).strict(), input);
  const row = await campaign(ctx, id, true);
  checkVersion(row, v);
  if (!['DRAFT','PENDING_APPROVAL','APPROVED'].includes(row.status)) throw failure('INVALID_TRANSITION');
  const now = nextTime(row);
  await ctx.tx.marketingCampaign.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: ctx.actorId, cancellationReason: reason, updatedAt: now } });
  // Decisions already made stay on record.
  await ctx.tx.marketingApproval.updateMany({ where: { scopeId: ctx.scopeId, status: 'PENDING',
    OR: [{ campaignId: id }, { contentId: { in: row.contentRecords.map(c => c.id) } }] }, data: { status: 'CANCELLED' } });
  await ctx.tx.marketingDelivery.updateMany({ where: { scopeId: ctx.scopeId, campaignId: id, status: { in: ['PENDING','QUEUED'] } },
    data: { status: 'CANCELLED', errorCode: 'CAMPAIGN_CANCELLED', completedAt: now } });
  await closeSchedules(ctx, id, reason);
  await recordEmail(ctx, id, 'EMAIL_CAMPAIGN_CANCELLED');
  return present(await campaign(ctx, id));
}

export async function ownValues(ctx: Context): Promise<Values> {
  if (ctx.dealerId) {
    const dealer = await ctx.tx.dealer.findUnique({ where: { id: ctx.dealerId }, select: { companyName: true, phone: true } });
    return { companyName: dealer?.companyName, contactNumber: dealer?.phone };
  }
  const env = process.env;
  return { companyName: env.MARKETING_COMPANY_NAME, contactNumber: env.MARKETING_CONTACT_NUMBER, website: env.MARKETING_WEBSITE_URL, bookingLink: env.MARKETING_BOOKING_URL };
}
const footer = { en: ['You receive this email because you agreed to marketing messages.', 'Unsubscribe'],
  hi: ['आपको यह ईमेल इसलिए मिला है क्योंकि आपने मार्केटिंग संदेशों के लिए सहमति दी थी।', 'सदस्यता समाप्त करें'] } as const;

// Renders the stored content for one person and adds the unsubscribe link and headers.
async function compose(ctx: Context, row: Row, person: { displayName: string | null }, recipient: { id: string; scopeId: string; email: string } | null, samples: Values = {}) {
  const [content] = row.contentRecords;
  const language = content.language as Language;
  const { known } = await recordValues(ctx, row, language);
  const out = renderTemplate({ channel: 'EMAIL', subject: content.subject, body: content.htmlBody ?? '', textBody: content.textBody, ctaText: null, ctaUrl: null, hashtags: [] },
    { ...samples, ...Object.fromEntries(Object.entries({ ...await ownValues(ctx), ...known, customerName: person.displayName ?? undefined }).filter(([, value]) => value)) });
  const { appUrl, apiUrl } = emailConfig();
  const token = recipient && unsubscribeToken(recipient);
  // The page takes the token from the fragment, which browsers do not send to servers.
  const page = token && appUrl ? appUrl + '/unsubscribe#' + token : 'https://example.invalid/unsubscribe';
  const oneClick = token && apiUrl ? apiUrl + '/api/marketing/public/unsubscribe/' + token : null;
  const [why, label] = footer[language];
  return { subject: out.subject ?? '', missing: out.missing, linked: !!oneClick && !!appUrl,
    html: out.html + '\n<hr><p>' + why + ' <a href="' + escapeHtml(page) + '">' + label + '</a></p>', text: out.text + '\n\n' + why + '\n' + label + ': ' + page,
    headers: (oneClick ? { 'List-Unsubscribe': '<' + oneClick + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {}) as Record<string, string> };
}
export async function previewEmail(ctx: Context, id: string, q: z.output<typeof previewQuery>) {
  const row = await campaign(ctx, id);
  const recipient = q.recipientId ? await ctx.tx.marketingRecipient.findFirst({ where: { scopeId: ctx.scopeId, campaignId: id, id: q.recipientId } }) : null;
  if (q.recipientId && !recipient) throw failure('NOT_FOUND');
  const language = row.contentRecords[0].language as Language;
  const { warnings } = await recordValues(ctx, row, language);
  // A preview never contains a working unsubscribe link.
  const { subject, html, text: plain, missing } = await compose(ctx, row, recipient ?? { displayName: synthetic[language].customerName ?? null }, null);
  return { subject, html, text: plain, missing, warnings, sample: !recipient, to: recipient && mask(recipient.email) };
}

// Builds a message for the signed-in user's own address and hands it to the mock provider. Nothing leaves the server.
export async function testEmail(ctx: Context, id: string, input: unknown) {
  validateFields(z.object({}).strict(), input);
  requireDryRun();
  const row = await campaign(ctx, id);
  if (stageOf(row) === 'CANCELLED') throw failure('INVALID_TRANSITION');
  const user = await ctx.tx.user.findUniqueOrThrow({ where: { id: ctx.actorId }, select: { name: true, email: true } });
  const to = validateFields(z.object({ email }), { email: user.email }).email;
  const message = await compose(ctx, row, { displayName: user.name }, null);
  const { sender, senderName, replyTo } = emailConfig();
  const outcome = message.missing.length ? null : await new MockEmailProvider().send({ ...message, deliveryId: id, to,
    from: { email: sender ?? 'sender@example.invalid', name: senderName ?? 'Sample sender' }, replyTo });
  await recordEmail(ctx, id, 'EMAIL_TEST_PREPARED');
  return { simulated: true as const, provider: 'MOCK' as const, passed: outcome?.outcome === 'ACCEPTED', to: mask(to), subject: message.subject,
    missing: message.missing, senderConfigured: !!sender && !!senderName };
}

function requireDryRun() {
  const flags = marketingFlags();
  if (!flags.requested.email) throw failure('EMAIL_DISABLED');
  // While dry run is off, a simulation could be mistaken for a real run.
  if (!flags.dryRun) throw failure('INVALID_TRANSITION');
}
function requireMode(ctx: Context, mode: MarketingExecutionMode) {
  if (mode === 'DRY_RUN') return requireDryRun();
  // No role holds MARKETING_PUBLISH, so this is closed even when every setting is present.
  if (!ctx.permissions.includes('MARKETING_PUBLISH') || liveBlockers().length) throw failure('LIVE_DISABLED');
}

// ---- Execution contract, also for the queue worker of Phase 10 ----
// startExecution creates one delivery for each prepared recipient. Repeating it adds nothing.
export async function startExecution(ctx: Context, id: string, input: unknown, mode: MarketingExecutionMode) {
  const v = validateFields(version, input);
  requireMode(ctx, mode);
  const row = await campaign(ctx, id, true);
  checkVersion(row, v);
  const [content] = row.contentRecords;
  await requireApproval(ctx, { scopeId: ctx.scopeId, campaignId: id, campaignRevision: row.revision, contentId: content.id, contentRevision: content.revision });
  await requireReady(ctx, row);
  const recipients = await ctx.tx.marketingRecipient.findMany({ where: { scopeId: ctx.scopeId, campaignId: id, deliveryRecords: { none: { contentId: content.id, mode } } }, select: { id: true } });
  const prefix = mode === 'LIVE' ? liveKeyPrefix(emailConfig().accountKey!) : 'DRY_RUN:';
  for (let i = 0; i < recipients.length; i += 1000)
    await ctx.tx.marketingDelivery.createMany({ skipDuplicates: true, data: recipients.slice(i, i + 1000).map(r => ({ scopeId: ctx.scopeId, channel: 'EMAIL' as const,
      campaignId: id, contentId: content.id, recipientId: r.id, mode, executionKey: prefix + content.id + ':' + r.id })) });
  return { contentId: content.id };
}

async function stillOwned(ctx: Context, r: { rawLeadId: string | null; leadId: string | null; customerId: string | null }) {
  const where = (id: string) => ({ where: { id, dealerId: ctx.dealerId } });
  if (r.rawLeadId) return await ctx.tx.rawLead.count(where(r.rawLeadId)) === 1;
  if (r.leadId) return await ctx.tx.lead.count(where(r.leadId)) === 1;
  return !!r.customerId && await ctx.tx.customer.count(where(r.customerId)) === 1;
}

// Rechecks everything for one recipient and takes the delivery. Returns null when there is nothing to send.
async function claim(ctx: Context, id: string): Promise<{ mode: MarketingExecutionMode; message: EmailMessage } | null> {
  const found = await ctx.tx.marketingDelivery.findFirst({ where: { scopeId: ctx.scopeId, id, channel: 'EMAIL' }, include: { recipient: true, content: true } });
  if (!found?.recipient) throw failure('NOT_FOUND');
  requireMode(ctx, found.mode);
  const row = await campaign(ctx, found.campaignId, true);
  await requireApproval(ctx, { scopeId: ctx.scopeId, campaignId: row.id, campaignRevision: row.revision, contentId: found.contentId, contentRevision: found.content.revision });
  await requireReady(ctx, row);
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingDelivery" WHERE id = ${id} FOR UPDATE`;
  const { status, attemptCount, nextRetryAt } = await ctx.tx.marketingDelivery.findUniqueOrThrow({ where: { id }, select: { status: true, attemptCount: true, nextRetryAt: true } });
  // Only an untouched delivery can be taken, or one that the scheduler released because the provider certainly did not take it.
  if (status !== 'PENDING' || attemptCount && !nextRetryAt) return null;
  const { recipient } = found;
  const now = new Date();
  const stop = async (state: 'CANCELLED' | 'FAILED', errorCode: string, failureReason: string | null = null) => {
    await ctx.tx.marketingDelivery.update({ where: { id }, data: { status: state, errorCode, failureReason, completedAt: now } });
    if (state === 'FAILED') await recordSystem(ctx.tx, ctx.scopeId, 'MarketingDelivery', id, 'EMAIL_DELIVERY_FAILED');
    return null;
  };
  if (!await stillOwned(ctx, recipient)) return stop('CANCELLED', 'SOURCE_CHANGED');
  const [outcome] = await currentOutcomes(ctx, [recipient.email]);
  if (outcome !== 'ELIGIBLE') return stop('CANCELLED', outcome);
  const { missing, linked, ...message } = await compose(ctx, row, recipient, recipient);
  if (missing.length) return stop('FAILED', 'MISSING_VALUE', missing.join(', '));
  const { sender, senderName, replyTo } = emailConfig();
  // Without a working opt-out link nothing real may leave.
  if (found.mode === 'LIVE' && !linked) throw failure('LIVE_DISABLED');
  await ctx.tx.marketingDelivery.update({ where: { id }, data: { status: 'PROCESSING', attemptCount: attemptCount + 1, lastAttemptAt: now, nextRetryAt: null } });
  return { mode: found.mode, message: { ...message, deliveryId: id, to: recipient.email, replyTo,
    from: { email: sender ?? 'sender@example.invalid', name: senderName ?? 'Sample sender' } } };
}

// A dry run has no provider state in the database. PROCESSING with a completion time means that every check passed.
async function settle(ctx: Context, id: string, mode: MarketingExecutionMode, result: EmailOutcome) {
  const taken = await ctx.tx.marketingDelivery.findFirst({ where: { scopeId: ctx.scopeId, id, status: 'PROCESSING' }, select: { lastAttemptAt: true } });
  // A provider event can be faster than this step and is more precise.
  if (!taken) return;
  const now = new Date(Math.max(Date.now(), taken.lastAttemptAt?.getTime() ?? 0));
  const data: Prisma.MarketingDeliveryUpdateManyMutationInput = result.outcome === 'ACCEPTED' ?
    mode === 'LIVE' ? { status: 'PROVIDER_ACCEPTED', providerId: result.messageId } : { completedAt: now } :
    result.outcome === 'UNCERTAIN' && mode === 'LIVE' ? { status: 'UNCERTAIN', errorCode: result.code } :
    { status: 'FAILED', errorCode: result.code, completedAt: now };
  await ctx.tx.marketingDelivery.updateMany({ where: { id, status: 'PROCESSING' }, data });
  if (data.status === 'FAILED') await recordSystem(ctx.tx, ctx.scopeId, 'MarketingDelivery', id, 'EMAIL_DELIVERY_FAILED');
}

export type Run = <T>(work: (ctx: Context) => Promise<T>) => Promise<T>;
const safely = async (provider: EmailProvider, message: EmailMessage): Promise<EmailOutcome> => {
  try { return await provider.send(message); } catch { return { outcome: 'UNCERTAIN', code: 'NO_RESPONSE' }; }
};
// One recipient, at most one attempt. The claim is stored before the provider is called, so a crash can lose
// a message but cannot repeat it. Such a row stays PROCESSING and needs a person.
export async function attemptDelivery(run: Run, id: string, provider: EmailProvider) {
  const dry = await run(async ctx => {
    const taken = await claim(ctx, id);
    if (!taken || taken.mode === 'LIVE') return { taken };
    // A simulation uses the in-memory provider only and needs no second transaction.
    if (provider.name !== 'MOCK') throw failure('LIVE_DISABLED');
    await settle(ctx, id, taken.mode, await safely(provider, taken.message));
    return { taken: null };
  });
  if (!dry.taken) return;
  const result = await safely(provider, dry.taken.message);
  await run(ctx => settle(ctx, id, 'LIVE', result));
}

const batch = 25;
// A short, user-started simulation. Mass processing belongs to a durable queue, not to a request.
export async function dryRunEmail(run: Run, id: string, input: unknown, provider: EmailProvider = new MockEmailProvider()) {
  const ids = await run(async ctx => {
    const { contentId } = await startExecution(ctx, id, input, 'DRY_RUN');
    const rows = await ctx.tx.marketingDelivery.findMany({ where: { scopeId: ctx.scopeId, contentId, mode: 'DRY_RUN', status: 'PENDING' }, orderBy: { id: 'asc' }, take: batch, select: { id: true } });
    if (rows.length) await recordEmail(ctx, id, 'EMAIL_DRY_RUN_EXECUTED');
    return rows.map(r => r.id);
  });
  for (const delivery of ids) await attemptDelivery(run, delivery, provider);
  return run(async ctx => ({ simulated: true as const, provider: 'MOCK' as const, processed: ids.length, deliveries: await deliveryCounts(ctx, id) }));
}

export const deliveryState = (d: Pick<MarketingDelivery, 'mode' | 'status' | 'completedAt'>) =>
  d.mode === 'DRY_RUN' && d.status === 'PROCESSING' && d.completedAt ? 'DRY_RUN_PASSED' as const : d.status;
async function deliveryCounts(ctx: Context, campaignId?: string) {
  const where = { scopeId: ctx.scopeId, channel: 'EMAIL' as const, campaignId };
  const groups = await ctx.tx.marketingDelivery.groupBy({ by: ['mode','status'], where, _count: true });
  const count = (mode: MarketingExecutionMode, ...status: string[]) => groups.filter(g => g.mode === mode && status.includes(g.status)).reduce((sum, g) => sum + g._count, 0);
  const passed = await ctx.tx.marketingDelivery.count({ where: { ...where, mode: 'DRY_RUN', status: 'PROCESSING', completedAt: { not: null } } });
  return { dryRun: { passed, failed: count('DRY_RUN','FAILED'), excluded: count('DRY_RUN','CANCELLED'), waiting: count('DRY_RUN','PENDING') },
    // Accepted by the provider is not delivered, and neither includes simulations.
    live: { waiting: count('LIVE','PENDING','QUEUED','PROCESSING'), accepted: count('LIVE','PROVIDER_ACCEPTED'), delivered: count('LIVE','DELIVERED'),
      failed: count('LIVE','FAILED'), uncertain: count('LIVE','UNCERTAIN'), cancelled: count('LIVE','CANCELLED') } };
}

export async function listRecipients(ctx: Context, id: string, q: z.output<typeof recipientQuery>) {
  const row = await campaign(ctx, id);
  const where = { scopeId: ctx.scopeId, campaignId: id };
  const total = await ctx.tx.marketingRecipient.count({ where });
  const rows = await ctx.tx.marketingRecipient.findMany({ where, orderBy: { email: 'asc' }, skip: (q.page - 1) * 20, take: 20,
    include: { deliveryRecords: { where: { contentId: row.contentRecords[0].id } } } });
  const now = await currentOutcomes(ctx, rows.map(r => r.email));
  return { total, page: q.page, items: rows.map((r, i) => {
    const state = (mode: MarketingExecutionMode) => { const d = r.deliveryRecords.find(x => x.mode === mode);
      return d ? { state: deliveryState(d), code: d.errorCode, at: d.completedAt ?? d.updatedAt } : null; };
    return { id: r.id, email: mask(r.email), displayName: r.displayName, outcome: now[i], dryRun: state('DRY_RUN'), live: state('LIVE') };
  }) };
}

export async function emailMetrics(ctx: Context) {
  const { scopeId } = ctx;
  const mail = { scopeId, contentRecords: { some: { channel: 'EMAIL' as const } } };
  const consent = (status: 'SUPPRESSED' | 'UNSUBSCRIBED') => ctx.tx.marketingConsent.count({ where: { scopeId, channel: 'EMAIL', status } });
  const people = await ctx.tx.marketingRecipient.findMany({ where: { scopeId, campaign: { status: { not: 'CANCELLED' } } }, distinct: ['email'], select: { email: true } });
  const now = await currentOutcomes(ctx, people.map(p => p.email));
  const eligible = now.filter(v => v === 'ELIGIBLE').length;
  return { campaigns: await ctx.tx.marketingCampaign.count({ where: mail }), recipients: people.length, eligible, excluded: people.length - eligible,
    suppressed: await consent('SUPPRESSED'), unsubscribed: await consent('UNSUBSCRIBED'), deliveries: await deliveryCounts(ctx) };
}

// Presence only. No value, address or key is returned, and nothing here proves that a sender is verified.
export function emailStatus() {
  const c = emailConfig();
  const flags = marketingFlags();
  return { emailRequested: flags.requested.email, dryRun: flags.dryRun, liveAvailable: false as const,
    configured: { providerKey: !!c.apiKey, providerAccount: !!c.accountKey, senderAddress: !!c.sender, senderName: !!c.senderName, replyTo: !!c.replyTo,
      unsubscribe: !!(c.unsubscribeSecret && c.apiUrl && c.appUrl), webhook: !!c.accountKey && c.webhookKeys.has(c.accountKey) },
    senderVerification: 'NOT_CHECKED' as const, queue: 'UNAVAILABLE' as const, scheduling: 'UNAVAILABLE' as const };
}

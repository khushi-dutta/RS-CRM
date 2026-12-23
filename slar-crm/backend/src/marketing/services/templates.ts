import { MarketingChannel, MarketingTemplate, MarketingTemplateStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { Context, requireScope } from './access';
import { getDiscount, nextTime } from './discounts';
import { findEvent } from './events';
import { recordLibrary } from './audit';
import { checkHtml, checkPlaceholders, linkTarget, renderTemplate, Values, variableNames } from './template-renderer';
import { pageNumber, scopeKey, search, text, timestamp, uuid, validateFields } from '../validation/common';
import { failure } from '../utils/errors';

export const templateCategories = ['FESTIVAL_GREETING','FESTIVAL_DISCOUNT','PROMOTIONAL_OFFER','COMPANY_ANNIVERSARY',
  'HOLIDAY_GREETING','SEASONAL_SOLAR','SOLAR_AWARENESS','CONSULTATION_INVITATION','CUSTOM_CONTENT'] as const;
export const templateLanguages = ['en','hi'] as const;
const block = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}]*(?:[\n\r\t][^\p{Cc}]*)*$/u);
const contentShape = z.object({
  category: z.enum(templateCategories), subject: text(200).nullable().default(null), body: block(20000),
  textBody: block(20000).nullable().default(null), ctaText: text(80).nullable().default(null), ctaUrl: text(500).nullable().default(null),
  hashtags: z.array(z.string().regex(/^#[\p{L}\p{M}\p{N}_]{1,50}$/u)).max(30).default([]),
}).strict();
const identity = { name: text(120), channel: z.nativeEnum(MarketingChannel), language: z.enum(templateLanguages) };
type Content = z.output<typeof contentShape>;
const checked = (v: Content & { channel: MarketingChannel }, ctx: z.RefinementCtx) => {
  const reject = (field: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
  const mail = v.channel === 'EMAIL';
  if (mail && !v.subject) reject('subject', 'REQUIRED');
  if (!mail) for (const field of ['subject','textBody'] as const) if (v[field]) reject(field, 'EMAIL_ONLY');
  if (mail && v.hashtags.length) reject('hashtags', 'SOCIAL_ONLY');
  for (const field of ['subject','body','textBody','ctaText'] as const) {
    const { names, problem } = checkPlaceholders(v[field] ?? '');
    if (problem) reject(field, problem);
    // A public post has no individual recipient.
    else if (!mail && names.includes('customerName')) reject(field, 'EMAIL_ONLY_VARIABLE');
  }
  if (mail) {
    const problem = checkHtml(v.body);
    if (problem) reject('body', problem);
  } else if (v.body.length > (v.channel === 'INSTAGRAM' ? 2200 : 5000)) reject('body', 'TOO_LONG');
  if (v.ctaUrl && !linkTarget(v.ctaUrl)) reject('ctaUrl', 'UNSAFE_URL');
  if (v.ctaUrl && !v.ctaText || mail && v.ctaText && !v.ctaUrl) reject(v.ctaUrl ? 'ctaText' : 'ctaUrl', 'REQUIRED');
};
const templateFields = contentShape.extend(identity).strict().superRefine(checked);
export const contentFields = contentShape.extend({ channel: identity.channel, language: identity.language }).strict().superRefine(checked);

export const templateQuery = z.object({ scopeId: scopeKey, page: pageNumber, search: search.optional(),
  channel: z.nativeEnum(MarketingChannel).optional(), language: z.enum(templateLanguages).optional(),
  category: z.enum(templateCategories).optional(), status: z.nativeEnum(MarketingTemplateStatus).default('ACTIVE') }).strict();

// The table has one body column. The remaining structured parts live in the branding JSON.
const extras = contentShape.pick({ textBody: true, ctaText: true, ctaUrl: true, hashtags: true });
const usedVariables = (v: Content) => [...new Set([v.subject, v.body, v.textBody, v.ctaText, v.ctaUrl]
  .flatMap(part => checkPlaceholders(part ?? '').names))].sort();
const stored = (v: Content) => ({ category: v.category, subject: v.subject, body: v.body, variables: usedVariables(v),
  branding: { textBody: v.textBody, ctaText: v.ctaText, ctaUrl: v.ctaUrl, hashtags: v.hashtags } });
const present = (row: MarketingTemplate) => ({ id: row.id, scopeId: row.scopeId, name: row.name, channel: row.channel,
  language: row.language, category: row.category, subject: row.subject, body: row.body, ...extras.parse(row.branding ?? {}),
  variables: row.variables, version: row.version, status: row.status, createdBy: row.createdBy,
  createdAt: row.createdAt, updatedAt: row.updatedAt });
const family = (row: MarketingTemplate) => ({ scopeId: row.scopeId, name: row.name, channel: row.channel, language: row.language });

export async function listTemplates(ctx: Context, q: z.output<typeof templateQuery>) {
  await requireScope(ctx, q.scopeId);
  // The newest version represents its template.
  const parts = [Prisma.sql`status::text = ${q.status}`];
  if (q.search) parts.push(Prisma.sql`name ILIKE ${'%' + q.search.replace(/[\\%_]/g, '\\$&') + '%'}`);
  if (q.channel) parts.push(Prisma.sql`channel::text = ${q.channel}`);
  if (q.language) parts.push(Prisma.sql`language = ${q.language}`);
  if (q.category) parts.push(Prisma.sql`category = ${q.category}`);
  const latest = Prisma.sql`FROM (SELECT DISTINCT ON (name, channel, language) * FROM "MarketingTemplate"
    WHERE "scopeId" = ${ctx.scopeId} ORDER BY name, channel, language, version DESC) latest WHERE ${Prisma.join(parts, ' AND ')}`;
  const [{ total }] = await ctx.tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total ${latest}`;
  const ids = await ctx.tx.$queryRaw<{ id: string }[]>`SELECT id ${latest} ORDER BY "updatedAt" DESC, id LIMIT 20 OFFSET ${(q.page - 1) * 20}`;
  const rows = await ctx.tx.marketingTemplate.findMany({ where: { scopeId: ctx.scopeId, id: { in: ids.map(r => r.id) } } });
  return { total, page: q.page, items: ids.map(({ id }) => present(rows.find(row => row.id === id)!)) };
}

async function template(ctx: Context, id: string) {
  const row = await ctx.tx.marketingTemplate.findFirst({ where: { scopeId: ctx.scopeId, id } });
  if (!row) throw failure('NOT_FOUND');
  return row;
}
export async function getTemplate(ctx: Context, id: string) {
  const row = await template(ctx, id);
  const versions = await ctx.tx.marketingTemplate.findMany({ where: family(row), orderBy: { version: 'desc' },
    select: { id: true, version: true, status: true, createdAt: true } });
  return { ...present(row), versions };
}

async function insert(ctx: Context, v: Content & { name: string; channel: MarketingChannel; language: string }, version: number) {
  return ctx.tx.marketingTemplate.create({ data: { ...stored(v), name: v.name, channel: v.channel, language: v.language,
    version, scopeId: ctx.scopeId, createdBy: ctx.actorId } });
}
export async function createTemplate(ctx: Context, input: unknown) {
  const v = validateFields(templateFields, input);
  if (await ctx.tx.marketingTemplate.count({ where: { scopeId: ctx.scopeId, name: v.name, channel: v.channel, language: v.language } }))
    throw failure('DUPLICATE');
  const row = await insert(ctx, v, 1);
  await recordLibrary(ctx, 'MarketingTemplate', row.id, 'TEMPLATE_CREATED');
  return present(row);
}

const version = z.object({ version: z.number().int().positive(), updatedAt: timestamp }).strict();
async function current(ctx: Context, id: string, v: z.output<typeof version>) {
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingTemplate" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
  const row = await template(ctx, id);
  const newer = await ctx.tx.marketingTemplate.count({ where: { ...family(row), version: { gt: row.version } } });
  if (newer || v.version !== row.version || Date.parse(v.updatedAt) !== row.updatedAt.getTime()) throw failure('STALE_REVISION');
  if (row.status !== 'ACTIVE') throw failure('INVALID_TRANSITION');
  return row;
}
const retire = (ctx: Context, row: MarketingTemplate) => ctx.tx.marketingTemplate.update({ where: { id: row.id },
  data: { status: 'ARCHIVED', updatedAt: nextTime(row) } });

// Content is never overwritten. An edit adds a version and archives the one it replaces.
export async function reviseTemplate(ctx: Context, id: string, input: unknown) {
  const { template: content, ...v } = validateFields(version.extend({ template: contentFields }).strict(), input);
  const row = await current(ctx, id, v);
  // Name, channel and language identify the version history. Duplicate to change them.
  if (content.channel !== row.channel || content.language !== row.language) throw failure('INVALID_REQUEST', 'channel: FIXED');
  await retire(ctx, row);
  const result = await insert(ctx, { ...content, name: row.name }, row.version + 1);
  await recordLibrary(ctx, 'MarketingTemplate', result.id, 'TEMPLATE_REVISED');
  return present(result);
}
export async function archiveTemplate(ctx: Context, id: string, input: unknown) {
  const result = await retire(ctx, await current(ctx, id, validateFields(version, input)));
  await recordLibrary(ctx, 'MarketingTemplate', id, 'TEMPLATE_ARCHIVED');
  return present(result);
}
export async function duplicateTemplate(ctx: Context, id: string, input: unknown) {
  const { name, language } = validateFields(z.object({ name: text(120), language: z.enum(templateLanguages).optional() }).strict(), input);
  const source = present(await template(ctx, id));
  const v = validateFields(templateFields, { name, language: language ?? source.language, channel: source.channel, category: source.category,
    subject: source.subject, body: source.body, textBody: source.textBody, ctaText: source.ctaText, ctaUrl: source.ctaUrl, hashtags: source.hashtags });
  if (await ctx.tx.marketingTemplate.count({ where: { scopeId: ctx.scopeId, name: v.name, channel: v.channel, language: v.language } }))
    throw failure('DUPLICATE');
  const row = await insert(ctx, v, 1);
  await recordLibrary(ctx, 'MarketingTemplate', row.id, 'TEMPLATE_DUPLICATED');
  return present(row);
}

export const synthetic: Record<typeof templateLanguages[number], Values> = {
  en: { customerName: 'Sample Customer', companyName: 'Sample Solar Company', festivalName: 'Sample Festival', eventName: 'Sample Event',
    discount: '[sample discount]', offerCode: 'SAMPLE', validUntil: '[sample date]', contactNumber: '00000 00000',
    website: 'https://example.invalid/', bookingLink: 'https://example.invalid/book' },
  hi: { customerName: 'नमूना ग्राहक', companyName: 'नमूना सोलर कंपनी', festivalName: 'नमूना त्योहार', eventName: 'नमूना कार्यक्रम',
    discount: '[नमूना छूट]', offerCode: 'SAMPLE', validUntil: '[नमूना तिथि]', contactNumber: '00000 00000',
    website: 'https://example.invalid/', bookingLink: 'https://example.invalid/book' },
};
const previewFields = z.object({ template: contentFields, eventId: uuid.nullable().default(null), promotionId: uuid.nullable().default(null),
  values: z.object(Object.fromEntries(variableNames.map(name => [name, text(300).optional()]))).strict().default({}) }).strict();
const amount = (value: string, currency: string, language: string) => new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en-IN',
  { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value as unknown as number);

export async function previewTemplate(ctx: Context, input: unknown) {
  const { template: content, eventId, promotionId, values } = validateFields(previewFields, input);
  const { language } = content;
  const { known, real, warnings } = await recordValues(ctx, { eventId, promotionId }, language);
  const samples = Object.fromEntries(Object.entries(synthetic[language]).filter(([name]) => !real.includes(name as keyof Values)));
  const used = usedVariables(content);
  return { ...renderTemplate(content, { ...samples, ...known, ...values }), variables: used, warnings,
    sampled: used.filter(name => name in samples && !(name in values)) };
}

// Facts from the selected event and offer. The reader's scope decides what can be selected.
export async function recordValues(ctx: Context, { eventId, promotionId }: { eventId: string | null; promotionId: string | null },
  language: typeof templateLanguages[number]) {
  const warnings: string[] = [];
  const known: Values = {};
  // A selected record replaces the samples completely: absent facts stay missing.
  const real: (keyof Values)[] = [];
  if (eventId) {
    const event = await findEvent(ctx, ctx.scopeId, eventId);
    real.push('festivalName', 'eventName');
    known.eventName = event.name;
    if (['FESTIVAL','NATIONAL_HOLIDAY'].includes(event.category)) known.festivalName = event.name;
    if (event.status !== 'VERIFIED') warnings.push('EVENT_UNVERIFIED');
  }
  if (promotionId) {
    const offer = await getDiscount(ctx, promotionId);
    real.push('discount', 'offerCode', 'validUntil');
    known.discount = offer.discountType === 'PERCENTAGE' ? offer.discountValue + '%' : amount(offer.discountValue, offer.currency, language);
    if (offer.code) known.offerCode = offer.code;
    // Expiry is exclusive, so show the last valid India day.
    known.validUntil = new Date(Date.parse(offer.expiresAt) - 1).toLocaleDateString(language === 'hi' ? 'hi-IN' : 'en-IN',
      { timeZone: 'Asia/Kolkata', dateStyle: 'long' });
    if (offer.effectiveStatus !== 'ACTIVE') warnings.push('OFFER_NOT_ACTIVE');
  }
  return { known, real, warnings };
}

import { z } from 'zod';
import { Context } from './access';
import { contentFields, createTemplate, previewTemplate, recordValues } from './templates';
import { createEmail, editEmail, getEmail, ownValues, requireLinks, submitEmail } from './emails';
import { createPost, editPost, getPost, submitPost } from './social-posts';
import { getMedia, presentMedia } from './social-media';
import { markStudioDraft } from './studio-notifications';
import { findEvent } from './events';
import { requireOccurrence } from './occurrences';
import { iso } from './calendar';
import { escapeHtml, safeUrl } from './template-renderer';
import { date, text, uuid, validateFields } from '../validation/common';
import { version } from './discounts';
import { failure } from '../utils/errors';

const link = uuid.nullable().default(null);
const context = { eventId: link, eventOccurrenceOn: date.nullable().default(null), promotionId: link, mediaId: link };
const previewInput = z.object({ template: contentFields, ...context }).strict();
const saveInput = z.object({ template: contentFields, ...context, name: text(120), target: z.enum(['campaign','template']),
  existing: version.extend({ id: uuid }).strict().optional(), audienceId: uuid.nullable().optional(), accountId: uuid.nullable().optional() }).strict();
const targetInput = version.extend({ channel: z.enum(['EMAIL','FACEBOOK','INSTAGRAM']) }).strict();

export async function validateStudioLinks(ctx: Context, input: { eventId: string | null; eventOccurrenceOn: string | null; promotionId: string | null }) {
  await requireLinks(ctx, input, false);
  await requireOccurrence(ctx, input);
  const event = input.eventId ? await findEvent(ctx, ctx.scopeId, input.eventId) : null;
  if (event?.fixedAnnual && !input.eventOccurrenceOn) throw failure('OCCURRENCE_REQUIRED');
  return event && { id: event.id, name: event.name, on: input.eventOccurrenceOn ?? iso(event.eventDate), status: event.status, updatedAt: event.updatedAt };
}

export async function studioBrand(ctx: Context) {
  const own = await ownValues(ctx);
  // Only the company may read its company profile; dealer scope uses its own dealer values.
  const setting = ctx.dealerId ? null : await ctx.tx.systemSetting.findUnique({ where: { key: 'COMPANY_PROFILE' }, select: { value: true } });
  let profile: { name?: string; phone?: string; website?: string; logoDataUrl?: string; brandColor?: string } = {};
  if (setting) {
    try { profile = z.object({ name: z.string().max(120).optional(), phone: z.string().max(80).optional(), website: z.string().max(300).optional(),
      logoDataUrl: z.string().optional(), brandColor: z.string().optional() }).parse(JSON.parse(setting.value)); }
    catch { /* malformed company profile is unavailable */ }
  }
  const website = own.website || profile.website;
  const logo = profile.logoDataUrl && profile.logoDataUrl.length <= 350000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(profile.logoDataUrl) ? profile.logoDataUrl : null;
  return { companyName: own.companyName || profile.name || null, contactNumber: own.contactNumber || profile.phone || null,
    website: website && safeUrl(website) ? website : null, bookingLink: own.bookingLink && safeUrl(own.bookingLink) ? own.bookingLink : null,
    logo, brandColor: profile.brandColor && /^#[0-9a-f]{6}$/i.test(profile.brandColor) ? profile.brandColor : null };
}

export async function studioPreview(ctx: Context, input: unknown) {
  const { template, eventId, eventOccurrenceOn, promotionId, mediaId } = validateFields(previewInput, input);
  const event = await validateStudioLinks(ctx, { eventId, eventOccurrenceOn, promotionId });
  if (mediaId && template.channel === 'EMAIL') throw failure('INVALID_REQUEST', 'mediaId: SOCIAL_ONLY');
  const media = mediaId ? presentMedia(await getMedia(ctx, mediaId)) : null;
  const brand = await studioBrand(ctx);
  const values = Object.fromEntries(Object.entries({ companyName: brand.companyName, contactNumber: brand.contactNumber,
    website: brand.website, bookingLink: brand.bookingLink }).filter(([, value]) => typeof value === 'string'));
  const preview = await previewTemplate(ctx, { template, eventId, promotionId, values });
  const { known } = await recordValues(ctx, { eventId, promotionId }, template.language);
  return { ...preview, media, brand, event, offer: promotionId ? { discount: known.discount ?? null, validUntil: known.validUntil ?? null, code: known.offerCode ?? null } : null };
}

function mailContent(template: z.output<typeof contentFields>) {
  const linkHtml = template.ctaText && template.ctaUrl ? '\n<p><a href="' +
    (template.ctaUrl.startsWith('{') ? template.ctaUrl : escapeHtml(template.ctaUrl)) + '">' + escapeHtml(template.ctaText) + '</a></p>' : '';
  return { language: template.language, subject: template.subject ?? '', body: template.body + linkHtml,
    textBody: template.textBody && template.textBody + (template.ctaText && template.ctaUrl ? '\n\n' + template.ctaText + ': ' + template.ctaUrl : '') };
}

export async function saveStudio(ctx: Context, input: unknown) {
  const { template, eventId, eventOccurrenceOn, promotionId, mediaId, name, target, existing, audienceId, accountId } = validateFields(saveInput, input);
  // Validate context and channel with the same services used by the standalone composers.
  await studioPreview(ctx, { template, eventId, eventOccurrenceOn, promotionId, mediaId });
  if (target === 'template') {
    if (existing || mediaId || audienceId || accountId) throw failure('INVALID_REQUEST');
    const row = await createTemplate(ctx, { ...template, name });
    return { id: row.id, target, channel: template.channel };
  }
  if (template.channel === 'EMAIL') {
    const current = existing && await getEmail(ctx, existing.id);
    if (accountId) throw failure('INVALID_REQUEST');
    const campaign = { name, description: current ? current.description : null, eventId, eventOccurrenceOn, promotionId,
      audienceId: audienceId === undefined ? current?.audience?.id ?? null : audienceId, content: mailContent(template) };
    const row = existing ? await editEmail(ctx, existing.id, { revision: existing.revision, updatedAt: existing.updatedAt, campaign }) :
      await createEmail(ctx, campaign);
    await markStudioDraft(ctx, row.id);
    return { id: row.id, target, channel: template.channel, revision: row.revision, updatedAt: row.updatedAt };
  }
  if (audienceId) throw failure('INVALID_REQUEST');
  const current = existing && await getPost(ctx, existing.id);
  if (current && current.platform !== template.channel) throw failure('INVALID_REQUEST');
  const post = { name, description: current ? current.description : null, platform: template.channel, language: template.language,
    eventId, eventOccurrenceOn, promotionId, mediaId, accountId: accountId === undefined ? current?.account?.id ?? null : accountId,
    caption: template.body, hashtags: template.hashtags, callToAction: template.ctaText ?
      template.ctaText + (template.ctaUrl ? ': ' + template.ctaUrl : '') : null };
  const row = existing ? await editPost(ctx, existing.id, { revision: existing.revision, updatedAt: existing.updatedAt, post }) : await createPost(ctx, post);
  await markStudioDraft(ctx, row.id);
  return { id: row.id, target, channel: template.channel, revision: row.revision, updatedAt: row.updatedAt };
}

export async function submitStudio(ctx: Context, id: string, input: unknown) {
  const { channel, ...v } = validateFields(targetInput, input);
  const row = channel === 'EMAIL' ? await submitEmail(ctx, id, v) : await submitPost(ctx, id, v);
  return { id: row.id, status: row.stage };
}

import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Context, requireScope } from './access';
import { auditQuery, eventActions, discountActions, approvalActions, audienceActions, consentActions, templateActions, campaignActions, deliveryActions, socialAccountActions, mediaActions,
  postActions, publicationActions, scheduleActions, reminderActions, controlActions, uuid } from '../validation/common';
import { failure } from '../utils/errors';
import { notifyScheduleEvent, notifyStudioApproval } from './studio-notifications';

// Add an explicit action and a matching safe projection with each future operation.
export function auditMetadata(input: unknown) {
  const result = z.object({ ownership: z.enum(['COMPANY', 'DEALER']) }).safeParse(input);
  return result.success ? result.data : {};
}

export async function provisionScope(ctx: Context) {
  if (!ctx.permissions.includes('MARKETING_MANAGE')) throw failure('PERMISSION_DENIED');
  const scope = await ctx.tx.marketingScope.create({
    data: { id: ctx.scopeId, dealerId: ctx.dealerId }, select: { id: true },
  });
  await recordProvision(ctx);
  return scope;
}

async function recordProvision(ctx: Context) {
  return ctx.tx.marketingAuditLog.create({
    data: {
      actorId: ctx.actorId, scopeId: ctx.scopeId, action: 'SCOPE_PROVISIONED',
      entityType: 'MarketingScope', entityId: ctx.scopeId,
      changes: auditMetadata({ ownership: ctx.dealerId ? 'DEALER' : 'COMPANY' }),
    },
  });
}

export async function recordEvent(ctx: Context, entityId: string, action: typeof eventActions[number]) {
  await ctx.tx.marketingAuditLog.create({ data: {
    actorId: ctx.actorId, scopeId: ctx.scopeId, action, entityType: 'MarketingEvent', entityId,
    changes: auditMetadata({ ownership: ctx.dealerId ? 'DEALER' : 'COMPANY' }),
  } });
}

export async function recordDiscount(ctx: Context, entityId: string, action: typeof discountActions[number]) {
  await ctx.tx.marketingAuditLog.create({ data: { actorId: ctx.actorId, scopeId: ctx.scopeId,
    action, entityType: 'MarketingPromotion', entityId, changes: auditMetadata({ ownership: ctx.dealerId ? 'DEALER' : 'COMPANY' }) } });
}
export async function recordApproval(ctx: Context, entityId: string, action: typeof approvalActions[number]) {
  const event = await ctx.tx.marketingAuditLog.create({ data: { actorId: ctx.actorId, scopeId: ctx.scopeId,
    action, entityType: 'MarketingApproval', entityId, changes: auditMetadata({ ownership: ctx.dealerId ? 'DEALER' : 'COMPANY' }) } });
  await notifyStudioApproval(ctx, event);
}

const library = { MarketingAudience: audienceActions, MarketingConsent: consentActions, MarketingTemplate: templateActions } as const;
type Library = typeof library;
export async function recordLibrary<T extends keyof Library>(ctx: Context, entityType: T, entityId: string, action: Library[T][number]) {
  await ctx.tx.marketingAuditLog.create({ data: { actorId: ctx.actorId, scopeId: ctx.scopeId,
    action, entityType, entityId, changes: auditMetadata({ ownership: ctx.dealerId ? 'DEALER' : 'COMPANY' }) } });
}

const mail = { MarketingCampaign: campaignActions, MarketingDelivery: deliveryActions } as const;
export async function recordEmail(ctx: Context, entityId: string, action: typeof campaignActions[number]) {
  await ctx.tx.marketingAuditLog.create({ data: { actorId: ctx.actorId, scopeId: ctx.scopeId,
    action, entityType: 'MarketingCampaign', entityId, changes: auditMetadata({ ownership: ctx.dealerId ? 'DEALER' : 'COMPANY' }) } });
}
// Recipient and provider actions have no signed-in user, so they carry no actor.
export async function recordSystem(tx: Prisma.TransactionClient, scopeId: string, entityType: 'MarketingConsent' | 'MarketingDelivery',
  entityId: string, action: typeof consentActions[number] | typeof deliveryActions[number]) {
  await tx.marketingAuditLog.create({ data: { actorId: null, scopeId, action, entityType, entityId,
    changes: auditMetadata({ ownership: scopeId === 'company' ? 'COMPANY' : 'DEALER' }) } });
}

const social = { MarketingScope: ['SOCIAL_CONNECTION_STARTED'], MarketingSocialAccount: socialAccountActions, MarketingMedia: mediaActions,
  MarketingCampaign: postActions, MarketingDelivery: publicationActions } as const;
type Social = typeof social;
// The actor is absent when the provider caused the change.
export async function recordSocial<T extends keyof Social>(ctx: { tx: Prisma.TransactionClient; scopeId: string; actorId: string | null }, entityType: T, entityId: string,
  action: Social[T][number]) {
  await ctx.tx.marketingAuditLog.create({ data: { actorId: ctx.actorId, scopeId: ctx.scopeId, action, entityType, entityId,
    changes: auditMetadata({ ownership: ctx.scopeId === 'company' ? 'COMPANY' : 'DEALER' }) } });
}

const automation = { MarketingSchedule: scheduleActions, MarketingReminder: reminderActions, MarketingAutomationControl: controlActions } as const;
type Automation = typeof automation;
// The actor is absent when the scheduler caused the change.
export async function recordSchedule<T extends keyof Automation>(tx: Prisma.TransactionClient, scopeId: string, actorId: string | null, entityType: T, entityId: string,
  action: Automation[T][number]) {
  const event = await tx.marketingAuditLog.create({ data: { actorId, scopeId, action, entityType, entityId, changes: auditMetadata({ ownership: scopeId === 'company' ? 'COMPANY' : 'DEALER' }) } });
  await notifyScheduleEvent(tx, event);
}

export async function listAudit(ctx: Context, query: z.output<typeof auditQuery>) {
  if (!ctx.permissions.includes('MARKETING_VIEW_AUDIT')) throw failure('PERMISSION_DENIED');
  const scopeId = await requireScope(ctx, query.scopeId);
  const { page, limit, from, to } = query;
  const rows = await ctx.tx.marketingAuditLog.findMany({
    where: {
      scopeId, action: query.action,
      OR: [
        { entityType: 'MarketingScope', entityId: scopeId, action: 'SCOPE_PROVISIONED' },
        ...(query.includeEvents || query.action?.startsWith('EVENT_') ? [
          { entityType: 'MarketingEvent', action: { in: [...eventActions] } },
        ] : []),
        ...(query.includeDiscounts || query.action?.startsWith('DISCOUNT_') || query.action?.startsWith('APPROVAL_') ? [
          { entityType: 'MarketingPromotion', action: { in: [...discountActions] } },
          { entityType: 'MarketingApproval', action: { in: [...approvalActions] } },
        ] : []),
        ...(query.includeLibrary || /^(AUDIENCE|CONSENT|SUPPRESSION|TEMPLATE)_/.test(query.action ?? '') ?
          Object.entries(library).map(([entityType, actions]) => ({ entityType, action: { in: [...actions] } })) : []),
        ...(query.includeEmail || query.action?.startsWith('EMAIL_') ?
          Object.entries(mail).map(([entityType, actions]) => ({ entityType, action: { in: [...actions] } })) : []),
        ...(query.includeSocial || query.action?.startsWith('SOCIAL_') ?
          Object.entries(social).map(([entityType, actions]) => ({ entityType, action: { in: [...actions] } })) : []),
        ...(query.includeSchedules || query.action?.startsWith('SCHEDULE_') ?
          Object.entries(automation).map(([entityType, actions]) => ({ entityType, action: { in: [...actions] } })) : []),
      ],
      createdAt: { gte: from ? new Date(from) : undefined, lte: to ? new Date(to) : undefined },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit,
    select: { id: true, actorId: true, action: true, entityType: true, entityId: true, createdAt: true, changes: true },
  });
  return { page, limit, items: rows.map(row => ({
    ...row, id: uuid.parse(row.id), actorId: uuid.nullable().parse(row.actorId), changes: auditMetadata(row.changes),
  })) };
}

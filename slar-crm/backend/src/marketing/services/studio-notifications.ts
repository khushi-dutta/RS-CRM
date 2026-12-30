import { createHash } from 'crypto';
import type { MarketingAuditLog, Prisma } from '@prisma/client';
import type { UserRole } from '@slar-crm/shared';
import { resolveAccess, type Context } from './access';

type Transaction = Prisma.TransactionClient;
const draftAction = 'STUDIO_DRAFT_SAVED';
const sentAction = 'MARKETING_NOTIFICATION_DISPATCHED';

function identifier(parts: string[]) {
  const hex = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-4' + hex.slice(13, 16) + '-8' + hex.slice(17, 20) + '-' + hex.slice(20, 32);
}

export async function markStudioDraft(ctx: Context, campaignId: string) {
  await ctx.tx.marketingAuditLog.createMany({ skipDuplicates: true, data: [{
    id: identifier([ctx.scopeId, draftAction, campaignId]), scopeId: ctx.scopeId, actorId: ctx.actorId,
    action: draftAction, entityType: 'MarketingCampaign', entityId: campaignId,
  }] });
}

async function recipient(tx: Transaction, scopeId: string, userId: string) {
  const user = await tx.user.findUnique({ where: { id: userId },
    select: { id: true, name: true, role: true, dealerId: true, zoneId: true, language: true } });
  if (!user) return null;
  const access = await resolveAccess(tx, { ...user, role: user.role as UserRole });
  return access?.scopeId === scopeId && access.permissions.includes('MARKETING_MANAGE') ? user : null;
}

type Recipient = NonNullable<Awaited<ReturnType<typeof recipient>>>;
const copy = {
  MARKETING_CONTENT_REVIEW: [
    ['Marketing content review', 'A content revision is ready for independent review in Marketing Approvals.'],
    ['मार्केटिंग सामग्री की समीक्षा', 'मार्केटिंग अनुमोदन में सामग्री का संशोधन स्वतंत्र समीक्षा के लिए तैयार है।'],
  ],
  MARKETING_CONTENT_APPROVED: [
    ['Marketing content approved', 'Your content revision was approved. Review the campaign in Marketing.'],
    ['मार्केटिंग सामग्री स्वीकृत', 'आपका सामग्री संशोधन स्वीकृत हुआ। मार्केटिंग में अभियान देखें।'],
  ],
  MARKETING_CONTENT_REJECTED: [
    ['Marketing content rejected', 'Your content revision was rejected. See Marketing Approvals for feedback.'],
    ['मार्केटिंग सामग्री अस्वीकृत', 'आपका सामग्री संशोधन अस्वीकृत हुआ। प्रतिक्रिया के लिए मार्केटिंग अनुमोदन देखें।'],
  ],
  SCHEDULE_FAILED: [
    ['Campaign schedule failed', 'Review the failed attempt in Marketing Scheduling.'],
    ['अभियान अनुसूची विफल', 'मार्केटिंग अनुसूची में विफल प्रयास देखें।'],
  ],
  SCHEDULE_UNCERTAIN: [
    ['Campaign outcome uncertain', 'Review the result in Marketing Scheduling before taking action.'],
    ['अभियान का परिणाम अनिश्चित', 'कोई कार्रवाई करने से पहले मार्केटिंग अनुसूची में परिणाम देखें।'],
  ],
  SCHEDULE_COMPLETED: [
    ['Campaign schedule completed', 'Review the execution counts in Marketing Scheduling.'],
    ['अभियान अनुसूची पूरी हुई', 'मार्केटिंग अनुसूची में निष्पादन की गणना देखें।'],
  ],
  SCHEDULE_AUTOMATION_STOPPED: [
    ['Marketing automation stopped', 'The emergency stop is active for this workspace.'],
    ['मार्केटिंग स्वचालन रोका गया', 'इस कार्यक्षेत्र में आपातकालीन रोक सक्रिय है।'],
  ],
  SCHEDULE_AUTOMATION_RESUMED: [
    ['Marketing automation resumed', 'The emergency stop has been lifted for this workspace.'],
    ['मार्केटिंग स्वचालन फिर शुरू हुआ', 'इस कार्यक्षेत्र से आपातकालीन रोक हटा दी गई है।'],
  ],
} as const;

type Alert = keyof typeof copy;

async function send(tx: Transaction, source: MarketingAuditLog, alert: Alert, user: Recipient) {
  const id = identifier([source.scopeId, source.id, alert, user.id]);
  // The audit record and inbox row commit together. Dismissing an inbox item cannot erase this audit.
  const mark = await tx.marketingAuditLog.createMany({ skipDuplicates: true, data: [{
    id, scopeId: source.scopeId, actorId: source.actorId, action: sentAction,
    entityType: 'MarketingNotification', entityId: source.id,
  }] });
  if (!mark.count) return;
  const [title, message] = copy[alert][user.language === 'hi' ? 1 : 0];
  await tx.notification.create({ data: {
    id, userId: user.id, type: alert, title, message, entityType: source.entityType, entityId: source.entityId,
  } });
}

export async function notifyStudioApproval(ctx: Context, source: MarketingAuditLog) {
  const approval = await ctx.tx.marketingApproval.findFirst({
    where: { id: source.entityId, scopeId: ctx.scopeId, contentId: { not: null } },
    select: { submittedBy: true, status: true, content: { select: { campaignId: true } } },
  });
  const campaignId = approval?.content?.campaignId;
  if (!approval || !campaignId || !await ctx.tx.marketingAuditLog.count({
    where: { id: identifier([ctx.scopeId, draftAction, campaignId]), scopeId: ctx.scopeId, action: draftAction },
  })) return;
  if (source.action === 'APPROVAL_SUBMITTED' && approval.status === 'PENDING') {
    // Select one independent active reviewer from the existing permission scope.
    const reviewer = await ctx.tx.user.findFirst({ where: { dealerId: ctx.dealerId,
      role: ctx.dealerId ? 'DEALER_ADMIN' : 'ADMIN', isActive: true, id: { not: approval.submittedBy } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
    const target = reviewer && await recipient(ctx.tx, ctx.scopeId, reviewer.id);
    if (target) await send(ctx.tx, source, 'MARKETING_CONTENT_REVIEW', target);
  } else if ((source.action === 'APPROVAL_APPROVED' && approval.status === 'APPROVED') ||
    (source.action === 'APPROVAL_REJECTED' && approval.status === 'REJECTED')) {
    const target = await recipient(ctx.tx, ctx.scopeId, approval.submittedBy);
    if (target) await send(ctx.tx, source, approval.status === 'APPROVED' ? 'MARKETING_CONTENT_APPROVED' : 'MARKETING_CONTENT_REJECTED', target);
  }
}

export async function notifyScheduleEvent(tx: Transaction, source: MarketingAuditLog) {
  const { action, scopeId, entityId, entityType } = source;
  if (entityType === 'MarketingSchedule' && (action === 'SCHEDULE_FAILED' || action === 'SCHEDULE_UNCERTAIN' || action === 'SCHEDULE_COMPLETED')) {
    const schedule = await tx.marketingSchedule.findFirst({ where: { id: entityId, scopeId },
      select: { createdBy: true, status: true } });
    if (!schedule || action !== 'SCHEDULE_' + schedule.status) return;
    const target = await recipient(tx, scopeId, schedule.createdBy);
    if (target) await send(tx, source, action, target);
  }
  if (entityType === 'MarketingAutomationControl' && (action === 'SCHEDULE_AUTOMATION_STOPPED' || action === 'SCHEDULE_AUTOMATION_RESUMED')) {
    const creators = await tx.marketingSchedule.findMany({ where: { scopeId, status: { in: ['PENDING', 'QUEUED', 'RUNNING', 'PAUSED'] } },
      select: { createdBy: true }, distinct: ['createdBy'] });
    const ids = new Set(creators.map(row => row.createdBy));
    if (source.actorId) ids.add(source.actorId);
    for (const id of ids) {
      const target = await recipient(tx, scopeId, id);
      if (target) await send(tx, source, action, target);
    }
  }
}

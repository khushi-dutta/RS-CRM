import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Context } from './access';
import { checkVersion, discount, nextTime } from './discounts';
import { recordDiscount, recordApproval } from './audit';
import { scopeKey, text, uuid, validate } from '../validation/common';
import { failure } from '../utils/errors';

export const targetKind = z.enum(['promotion','campaign','content']);
type Kind = z.infer<typeof targetKind>;
const submission = z.object({ target: targetKind, targetId: uuid, revision: z.number().int().positive(),
  updatedAt: z.string().datetime({ offset: true }) }).strict();
const decision = z.object({ revision: z.number().int().positive(), action: z.enum(['approve','reject']),
  comments: text(1000).optional() }).strict().refine(v => v.action !== 'reject' || !!v.comments);
export const queueQuery = z.object({ scopeId: scopeKey, page: z.string().regex(/^[1-9]\d{0,3}$/).transform(Number).default('1'),
  status: z.enum(['PENDING','APPROVED','REJECTED','CANCELLED']).optional() }).strict();
const targetWhere = (kind: Kind, id: string) => kind === 'promotion' ? { promotionId: id } :
  kind === 'campaign' ? { campaignId: id } : { contentId: id };

async function target(ctx: Context, kind: Kind, id: string) {
  const where = { scopeId: ctx.scopeId, id };
  if (kind === 'promotion') return discount(ctx, id, true);
  if (kind === 'campaign') {
    await ctx.tx.$queryRaw`SELECT id FROM "MarketingCampaign" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
    const row = await ctx.tx.marketingCampaign.findFirst({ where });
    if (!row) throw failure('NOT_FOUND');
    if (row.cancelledAt) throw failure('INVALID_TRANSITION');
    return row;
  }
  const identity = await ctx.tx.marketingContent.findFirst({ where, select: { campaignId: true } });
  if (!identity) throw failure('NOT_FOUND');
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingCampaign" WHERE "scopeId" = ${ctx.scopeId} AND id = ${identity.campaignId} FOR UPDATE`;
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingContent" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
  const row = await ctx.tx.marketingContent.findFirst({ where });
  if (!row) throw failure('NOT_FOUND');
  if (await ctx.tx.marketingContent.count({ where: { scopeId: ctx.scopeId, campaignId: row.campaignId,
    language: row.language, channel: row.channel, revision: { gt: row.revision } } })) throw failure('STALE_REVISION');
  const campaign = await ctx.tx.marketingCampaign.findFirst({ where: { scopeId: ctx.scopeId, id: row.campaignId } });
  if (!campaign || campaign.cancelledAt || ['CANCELLED','RUNNING','COMPLETED','SCHEDULED'].includes(campaign.status))
    throw failure('INVALID_TRANSITION');
  return row;
}

async function updateTarget(ctx: Context, kind: Kind, id: string, state: 'PENDING_APPROVAL'|'APPROVED'|'DRAFT',
  updatedAt: Date) {
  if (kind === 'promotion') await ctx.tx.marketingPromotion.update({ where: { id }, data: { status: state, updatedAt } });
  else if (kind === 'campaign') await ctx.tx.marketingCampaign.update({ where: { id }, data: { status: state, updatedAt } });
  else await ctx.tx.marketingContent.update({ where: { id }, data: { status: state === 'DRAFT' ? 'REJECTED' : state, updatedAt } });
}

export async function submit(ctx: Context, input: unknown) {
  const { target: kind, targetId: id, ...version } = validate(submission, input);
  const row = await target(ctx, kind, id);
  checkVersion(row, version);
  if (row.status !== 'DRAFT') throw failure('INVALID_TRANSITION');
  if ('expiresAt' in row && row.expiresAt <= new Date()) throw failure('PROMOTION_EXPIRED');
  if (await ctx.tx.marketingApproval.count({ where: { scopeId: ctx.scopeId, ...targetWhere(kind, id) } }))
    throw failure('INVALID_TRANSITION');
  const approval = await ctx.tx.marketingApproval.create({ data: { scopeId: ctx.scopeId, ...targetWhere(kind, id),
    revision: row.revision, submittedBy: ctx.actorId } });
  await updateTarget(ctx, kind, id, 'PENDING_APPROVAL', nextTime(row));
  if (kind === 'promotion') await recordDiscount(ctx, id, 'DISCOUNT_SUBMITTED');
  await recordApproval(ctx, approval.id, 'APPROVAL_SUBMITTED');
  return { id: approval.id, revision: approval.revision };
}

const include = { promotion: true, campaign: true, content: true,
  submittedByUser: { select: { name: true } }, reviewer: { select: { name: true } } } as const;
type Row = Prisma.MarketingApprovalGetPayload<{ include: typeof include }>;
function present(ctx: Context, row: Row) {
  const { promotion, campaign, content, submittedByUser, reviewer, ...approval } = row;
  return { ...approval, submitterName: submittedByUser.name, reviewerName: reviewer?.name ?? null,
    target: promotion ? 'promotion' : campaign ? 'campaign' : 'content',
    object: promotion ?? campaign ?? content,
    canReview: ctx.permissions.includes('MARKETING_APPROVE') && ctx.actorId !== row.submittedBy && row.status === 'PENDING' };
}
export async function approvalDetail(ctx: Context, id: string) {
  const row = await ctx.tx.marketingApproval.findFirst({ where: { scopeId: ctx.scopeId, id }, include });
  if (!row) throw failure('NOT_FOUND');
  return present(ctx, row);
}
export async function queue(ctx: Context, q: z.output<typeof queueQuery>) {
  const where = { scopeId: ctx.scopeId, status: q.status };
  const [total, rows] = await Promise.all([ctx.tx.marketingApproval.count({ where }),
    ctx.tx.marketingApproval.findMany({ where, include, orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }], skip: (q.page-1)*20, take: 20 })]);
  return { total, page: q.page, items: rows.map(row => present(ctx, row)) };
}

export async function decide(ctx: Context, id: string, input: unknown) {
  const v = validate(decision, input);
  if (!ctx.permissions.includes('MARKETING_APPROVE')) throw failure('PERMISSION_DENIED');
  const initial = await ctx.tx.marketingApproval.findFirst({ where: { scopeId: ctx.scopeId, id } });
  if (!initial) throw failure('NOT_FOUND');
  if (initial.submittedBy === ctx.actorId) throw failure('PERMISSION_DENIED');
  const kind = initial.promotionId ? 'promotion' : initial.campaignId ? 'campaign' : 'content';
  const objectId = (initial.promotionId ?? initial.campaignId ?? initial.contentId)!;
  const row = await target(ctx, kind, objectId);
  if (row.revision !== v.revision || initial.revision !== v.revision) throw failure('STALE_REVISION');
  if (initial.status !== 'PENDING' || row.status !== 'PENDING_APPROVAL') throw failure('INVALID_TRANSITION');
  if (await ctx.tx.marketingApproval.count({ where: { scopeId: ctx.scopeId, ...targetWhere(kind, objectId),
    revision: row.revision } }) !== 1) throw failure('DATABASE_CONFLICT');
  if (v.action === 'approve' && 'expiresAt' in row && row.expiresAt <= new Date()) throw failure('PROMOTION_EXPIRED');
  const actor = await ctx.tx.user.findFirst({ where: { id: initial.submittedBy, dealerId: ctx.dealerId,
    role: ctx.dealerId ? 'DEALER_ADMIN' : 'ADMIN', isActive: true } });
  if (!actor) throw failure('PERMISSION_DENIED');
  const updated = await ctx.tx.marketingApproval.updateMany({ where: { scopeId: ctx.scopeId, id, status: 'PENDING' },
    data: { status: v.action === 'approve' ? 'APPROVED' : 'REJECTED', reviewerId: ctx.actorId,
      reviewedAt: new Date(), comments: v.comments ?? null } });
  if (updated.count !== 1) throw failure('DATABASE_CONFLICT');
  await updateTarget(ctx, kind, objectId, v.action === 'approve' ? 'APPROVED' : 'DRAFT', nextTime(row));
  await recordApproval(ctx, id, v.action === 'approve' ? 'APPROVAL_APPROVED' : 'APPROVAL_REJECTED');
  if (kind === 'promotion') await recordDiscount(ctx, objectId, v.action === 'approve' ? 'DISCOUNT_APPROVED' : 'DISCOUNT_REJECTED');
  return approvalDetail(ctx, id);
}

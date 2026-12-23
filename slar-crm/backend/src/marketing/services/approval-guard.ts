import { z } from 'zod';
import { Context, requireScope } from './access';
import { scopeKey, uuid, validate } from '../validation/common';
import { failure } from '../utils/errors';

const revision = z.number().int().positive().max(2147483647);
const request = z.object({
  scopeId: scopeKey, campaignId: uuid, campaignRevision: revision, contentId: uuid, contentRevision: revision,
}).strict();

// Caller keeps the guarded operation in the same authorized serializable transaction.
// The offer has to be valid at the given moment, which for a new schedule is its planned time.
export async function requireApproval(ctx: Context, input: z.input<typeof request>, now = new Date()) {
  const args = validate(request, input);
  const scopeId = await requireScope(ctx, args.scopeId);
  const { campaignId, contentId } = args;
  // Serialize against status changes. Future approval writers must acquire
  // these same parent locks in this order before submitting a new decision.
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingCampaign"
    WHERE "scopeId" = ${scopeId} AND id = ${campaignId} FOR UPDATE`;
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingContent"
    WHERE "scopeId" = ${scopeId} AND "campaignId" = ${campaignId} AND id = ${contentId} FOR UPDATE`;
  const select = { revision: true, status: true } as const;
  const campaign = await ctx.tx.marketingCampaign.findFirst({
    where: { scopeId, id: campaignId }, select: { ...select, promotionId: true, cancelledAt: true },
  });
  const content = await ctx.tx.marketingContent.findFirst({
    where: { scopeId, campaignId, id: contentId }, select: { ...select, channel: true, language: true },
  });
  if (!campaign || !content) throw failure('NOT_FOUND');
  if (campaign.revision !== args.campaignRevision || content.revision !== args.contentRevision)
    throw failure('STALE_REVISION');
  if (campaign.cancelledAt || !['APPROVED', 'SCHEDULED'].includes(campaign.status) || content.status !== 'APPROVED')
    throw failure('APPROVAL_REQUIRED');
  const newer = await ctx.tx.marketingContent.findFirst({
    where: { scopeId, campaignId, channel: content.channel, language: content.language, revision: { gt: content.revision } },
    select: { id: true },
  });
  if (newer) throw failure('STALE_REVISION');

  async function check(target: { campaignId: string } | { contentId: string } | { promotionId: string }, version: number) {
    const rows = await ctx.tx.marketingApproval.findMany({
      where: { scopeId, ...target, revision: version },
      orderBy: { submittedAt: 'desc' }, take: 2,
      select: { status: true, submittedAt: true, reviewedAt: true, reviewerId: true, submittedBy: true },
    });
    const [latest, previous] = rows;
    if (!latest || latest.status !== 'APPROVED' || !latest.reviewerId || latest.reviewerId === latest.submittedBy ||
        !latest.reviewedAt || latest.reviewedAt > new Date() ||
        previous?.submittedAt.getTime() === latest.submittedAt.getTime()) throw failure('APPROVAL_REQUIRED');
    const participants = await ctx.tx.user.count({
      where: { id: { in: [latest.submittedBy, latest.reviewerId] }, dealerId: ctx.dealerId, isActive: true },
    });
    if (participants !== 2) throw failure('APPROVAL_REQUIRED');
  }
  await check({ campaignId }, campaign.revision);
  await check({ contentId }, content.revision);
  if (campaign.promotionId) {
    await ctx.tx.$queryRaw`SELECT id FROM "MarketingPromotion"
      WHERE "scopeId" = ${scopeId} AND id = ${campaign.promotionId} FOR UPDATE`;
    const promotion = await ctx.tx.marketingPromotion.findFirst({
      where: { scopeId, id: campaign.promotionId },
      select: { ...select, startsAt: true, expiresAt: true },
    });
    if (!promotion || !['ACTIVE', 'APPROVED'].includes(promotion.status)) throw failure('APPROVAL_REQUIRED');
    if (promotion.startsAt > now || promotion.expiresAt <= now) throw failure('PROMOTION_EXPIRED');
    await check({ promotionId: campaign.promotionId }, promotion.revision);
  }
}

import { Router, RequestHandler } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, authenticate } from '../../middlewares/auth';
import { prisma } from '../../lib/clients';
import { marketingFlags } from '../config/feature-flags';
import { authorized, resolveAccess } from '../services/access';
import { listAudit, provisionScope } from '../services/audit';
import { eventRoutes } from './events';
import { discountRoutes } from './discounts';
import { libraryRoutes } from './library';
import { emailRoutes, publicEmailRoutes } from './emails';
import { scheduleRoutes } from './schedules';
import { studioRoutes } from './studio';
import { publicSocialRoutes, socialRoutes } from './social';
import { auditAction, auditQuery, empty, scopeKey, uuid, validate } from '../validation/common';
import { failure, safeError } from '../utils/errors';

const router = Router();
// Unsubscribe links and signed provider events have no session. Everything after this needs one.
router.use(publicEmailRoutes);
router.use(publicSocialRoutes);
router.use(authenticate);
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const scope = z.object({ id: scopeKey }).strict();
const capabilities = z.object({
  enabled: z.boolean(), dryRun: z.boolean(), authorized: z.boolean(),
  requested: z.object({ email: z.boolean(), social: z.boolean(), ai: z.boolean() }).strict(),
  available: z.object({ email: z.literal(false), social: z.literal(false), ai: z.literal(false) }).strict(),
  operations: z.array(z.enum(['me', 'scopes', 'provisionScope', 'auditLogs'])),
}).strict();
const profile = z.object({
  userId: uuid, scopeId: scopeKey,
  permissions: z.array(z.enum(['MARKETING_VIEW', 'MARKETING_MANAGE', 'MARKETING_VIEW_AUDIT'])),
}).strict();
const auditPage = z.object({
  page: z.number().int().positive(), limit: z.number().int().positive().max(100),
  items: z.array(z.object({
    id: uuid, actorId: uuid.nullable(), action: auditAction,
    entityType: z.enum(['MarketingScope', 'MarketingEvent','MarketingPromotion','MarketingApproval',
      'MarketingAudience','MarketingConsent','MarketingTemplate','MarketingCampaign','MarketingDelivery',
      'MarketingSocialAccount','MarketingMedia','MarketingSchedule','MarketingReminder','MarketingAutomationControl']), entityId: z.union([scopeKey, uuid]), createdAt: z.date(),
    changes: z.object({ ownership: z.enum(['COMPANY', 'DEALER']).optional() }).strict(),
  }).strict()).max(100),
}).strict();

function endpoint<T extends z.ZodTypeAny>(schema: T, output: z.ZodTypeAny,
  handle: (identity: NonNullable<AuthenticatedRequest['user']>, query: z.output<T>) => Promise<unknown>,
  status = 200): RequestHandler {
  return async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) throw failure('PERMISSION_DENIED');
      if (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) {
        if (!req.is('application/json')) throw failure('INVALID_REQUEST');
        validate(empty, req.body);
      }
      const params = new URLSearchParams(req.originalUrl.split('?').slice(1).join('?'));
      const filters: Record<string, string> = Object.create(null);
      for (const [key, value] of params) {
        if (key in filters || key === '__proto__') throw failure('INVALID_REQUEST');
        filters[key] = value;
      }
      const data = await handle(req.user, validate(schema, filters));
      res.status(status).json({ success: true, data: output.parse(data) });
    } catch (error) { next(safeError(error)); }
  };
}

router.get('/capabilities', endpoint(empty, capabilities, async identity => {
  const flags = marketingFlags();
  const access = flags.enabled ? await prisma.$transaction(tx => resolveAccess(tx, identity)) : null;
  return { ...flags, authorized: !!access, operations: access ? ['me', 'scopes', 'provisionScope', 'auditLogs'] : [] };
}));
router.get('/me', endpoint(empty, profile, identity => authorized(identity, 'MARKETING_VIEW',
  async ctx => ({ userId: ctx.actorId, scopeId: ctx.scopeId, permissions: ctx.permissions.filter(p => p !== 'MARKETING_APPROVE') }))));
router.get('/scopes', endpoint(empty, z.array(scope).max(1), identity => authorized(identity, 'MARKETING_VIEW',
  ctx => ctx.tx.marketingScope.findMany({
    where: { id: ctx.scopeId, dealerId: ctx.dealerId }, select: { id: true },
  }))));
router.post('/scopes', endpoint(empty, scope, identity => authorized(identity, 'MARKETING_MANAGE', provisionScope), 201));
router.get('/audit-logs', endpoint(auditQuery, auditPage, (identity, query) => authorized(identity, 'MARKETING_VIEW_AUDIT',
  ctx => listAudit(ctx, query))));

router.use(eventRoutes);
router.use(discountRoutes);
router.use(libraryRoutes);
router.use(emailRoutes);
router.use(socialRoutes);
router.use(scheduleRoutes);
router.use(studioRoutes);
export default router;

// Express parses JSON before routing. Never echo parser diagnostics or request fragments.
export const marketingInputError: import('express').ErrorRequestHandler = (err, _req, _res, next) => {
  next(err?.status >= 400 && err.status < 500 ? failure('INVALID_REQUEST') : safeError(err));
};

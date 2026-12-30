import { Router, RequestHandler } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../../middlewares/auth';
import { authorized, Context, Permission, requireScope } from '../services/access';
import { empty, scopeKey, timestamp, uuid, validate } from '../validation/common';
import { failure, safeError } from '../utils/errors';
import { archiveDiscount, createDiscount, editDiscount, getDiscount, listDiscounts, listQuery, metrics, preview } from '../services/discounts';
import { approvalDetail, decide, queue, queueQuery, submit } from '../services/approvals';

export const discountRoutes = Router();
export const scope = z.object({ scopeId: scopeKey }).strict();
export function route<T extends z.ZodType<{ scopeId: string }>>(schema: T, permission: Permission, write: boolean,
  fn: (ctx: Context, query: z.output<T>, id: string, body: unknown) => Promise<unknown>, status = 200): RequestHandler {
  return async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) throw failure('PERMISSION_DENIED');
      const params: Record<string,string> = Object.create(null);
      for (const [key, value] of new URLSearchParams(req.originalUrl.split('?').slice(1).join('?'))) {
        if (key in params || key === '__proto__') throw failure('INVALID_REQUEST');
        params[key] = value;
      }
      if (write && !req.is('application/json')) throw failure('INVALID_REQUEST');
      if (!write) validate(empty, req.body ?? {});
      const query = validate(schema, params);
      const id = req.params.id ? validate(uuid, req.params.id) : '';
      const data = await authorized(req.user, permission, async ctx => {
        await requireScope(ctx, query.scopeId);
        return fn(ctx, query, id, req.body);
      });
      res.status(status).json({ success: true, data });
    } catch (error) { next(safeError(error)); }
  };
}
discountRoutes.get('/discounts', route(listQuery, 'MARKETING_VIEW', false, listDiscounts));
discountRoutes.post('/discounts', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => createDiscount(ctx, body), 201));
discountRoutes.post('/discounts/preview', route(scope, 'MARKETING_VIEW', true, (ctx, _q, _id, body) => preview(ctx, body)));
discountRoutes.get('/discounts/metrics', route(scope, 'MARKETING_VIEW', false, metrics));
discountRoutes.get('/discounts/:id', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => getDiscount(ctx, id)));
discountRoutes.patch('/discounts/:id', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => editDiscount(ctx, id, body, false)));
discountRoutes.post('/discounts/:id/replace', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => editDiscount(ctx, id, body, true), 201));
discountRoutes.post('/discounts/:id/archive', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => archiveDiscount(ctx, id, body)));
discountRoutes.post('/discounts/:id/preview', route(scope, 'MARKETING_VIEW', true, (ctx, _q, id, body) => preview(ctx, body, id)));
discountRoutes.post('/discounts/:id/submit', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => {
  const v = validate(z.object({ revision: z.number().int().positive(), updatedAt: timestamp }).strict(), body);
  return submit(ctx, { ...v, target: 'promotion', targetId: id });
}));
discountRoutes.get('/approvals', route(queueQuery, 'MARKETING_VIEW', false, queue));
discountRoutes.post('/approvals/submit', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => submit(ctx, body)));
discountRoutes.get('/approvals/:id', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => approvalDetail(ctx, id)));
discountRoutes.post('/approvals/:id/decision', route(scope, 'MARKETING_APPROVE', true, (ctx, _q, id, body) => decide(ctx, id, body)));

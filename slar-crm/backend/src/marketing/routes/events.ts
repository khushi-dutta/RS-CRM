import { Router, RequestHandler } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth';
import { authorized } from '../services/access';
import { createEvent, changeEvent, findEvent } from '../services/events';
import { filters, listEvents, ownerQuery, present } from '../services/calendar';
import { empty, uuid, validate } from '../validation/common';
import { failure, safeError } from '../utils/errors';

export const eventRoutes = Router();
function handler(action: 'list' | 'upcoming' | 'detail' | 'create' | 'archive' | 'restore' | 'edit'): RequestHandler {
  return async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) throw failure('PERMISSION_DENIED');
      const params: Record<string,string> = Object.create(null);
      for (const [key, value] of new URLSearchParams(req.originalUrl.split('?').slice(1).join('?'))) {
        if (key in params || key === '__proto__') throw failure('INVALID_REQUEST');
        params[key] = value;
      }
      const write = ['create','archive','restore','edit'].includes(action);
      if (write && !req.is('application/json')) throw failure('INVALID_REQUEST');
      if (!write) validate(empty, req.body ?? {});
      const data = await authorized(req.user, write ? 'MARKETING_MANAGE' : 'MARKETING_VIEW', async ctx => {
        if (action === 'list' || action === 'upcoming')
          return listEvents(ctx, validate(filters, params), action === 'upcoming');
        const { scopeId } = validate(ownerQuery, params);
        if (action === 'create') return createEvent(ctx, scopeId, req.body);
        const id = validate(uuid, req.params.id);
        if (action === 'detail') return present(await findEvent(ctx, scopeId, id));
        return changeEvent(ctx, scopeId, id, req.body, action);
      });
      res.status(action === 'create' ? 201 : 200).json({ success: true, data });
    } catch (error) { next(safeError(error)); }
  };
}

eventRoutes.get(['/calendar','/events'], handler('list'));
eventRoutes.get('/events/upcoming', handler('upcoming'));
eventRoutes.post('/events', handler('create'));
eventRoutes.get('/events/:id', handler('detail'));
eventRoutes.patch('/events/:id', handler('edit'));
eventRoutes.post('/events/:id/archive', handler('archive'));
eventRoutes.post('/events/:id/restore', handler('restore'));

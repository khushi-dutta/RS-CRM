import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth';
import { marketingFlags } from '../config/feature-flags';
import { authorized, Context, requireScope } from '../services/access';
import { automationHealth } from '../services/automation';
import type { Run } from '../services/emails';
import { cancelReminder, createReminder, listReminders, reminderQuery } from '../services/reminders';
import { cancelSchedule, candidateQuery, controlState, createSchedule, getSchedule, listCandidates, listSchedules, pauseSchedule, reconcileSchedule, reschedule, resumeAutomation,
  resumeSchedule, scheduleQuery, stopAutomation } from '../services/schedules';
import { MetaProvider } from '../services/social-provider';
import { failure, safeError } from '../utils/errors';
import { uuid, validate } from '../validation/common';
import { route, scope } from './discounts';

export const scheduleRoutes = Router();
// A running worker can collide with a decision of a person. The decision is repeated instead of being refused, above all the emergency stop.
function change(fn: (run: Run, id: string, body: unknown) => Promise<unknown>, status = 200): RequestHandler {
  return async (req: AuthenticatedRequest, res, next) => {
    try {
      const { user } = req;
      if (!user) throw failure('PERMISSION_DENIED');
      if (!req.is('application/json')) throw failure('INVALID_REQUEST');
      const { scopeId } = validate(scope, req.query);
      const id = req.params.id ? validate(uuid, req.params.id) : '';
      const run: Run = async work => {
        for (let attempt = 1; ; attempt++) {
          try { return await authorized(user, 'MARKETING_MANAGE', async ctx => { await requireScope(ctx, scopeId); return work(ctx); }); }
          catch (error) {
            if ((error as { code?: string }).code !== 'DATABASE_CONFLICT' || attempt === 6) throw error;
            await new Promise(resolve => setTimeout(resolve, attempt * 20 + Math.random() * 40));
          }
        }
      };
      res.status(status).json({ success: true, data: await fn(run, id, req.body) });
    } catch (error) { next(safeError(error)); }
  };
}
const simple = (fn: (ctx: Context, id: string, body: unknown) => Promise<unknown>, status = 200) => change((run, id, body) => run(ctx => fn(ctx, id, body)), status);

scheduleRoutes.get('/schedules', route(scheduleQuery, 'MARKETING_VIEW', false, listSchedules));
scheduleRoutes.post('/schedules', simple((ctx, _id, body) => createSchedule(ctx, body), 201));
scheduleRoutes.get('/schedules/candidates', route(candidateQuery, 'MARKETING_VIEW', false, listCandidates));
scheduleRoutes.get('/schedules/status', route(scope, 'MARKETING_VIEW', false, async ctx => {
  const { dryRun, requested } = marketingFlags();
  return { ...await automationHealth(), dryRun, liveAvailable: false as const, channels: { email: requested.email, social: requested.social }, control: await controlState(ctx) };
}));
scheduleRoutes.post('/schedules/stop', simple((ctx, _id, body) => stopAutomation(ctx, body)));
scheduleRoutes.post('/schedules/resume', simple((ctx, _id, body) => resumeAutomation(ctx, body)));
scheduleRoutes.get('/schedules/reminders', route(reminderQuery, 'MARKETING_VIEW', false, listReminders));
scheduleRoutes.post('/schedules/reminders', simple((ctx, _id, body) => createReminder(ctx, body), 201));
scheduleRoutes.post('/schedules/reminders/:id/cancel', simple(cancelReminder));
scheduleRoutes.get('/schedules/:id', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => getSchedule(ctx, id)));
scheduleRoutes.patch('/schedules/:id', simple(reschedule));
scheduleRoutes.post('/schedules/:id/pause', simple(pauseSchedule));
scheduleRoutes.post('/schedules/:id/resume', simple(resumeSchedule));
scheduleRoutes.post('/schedules/:id/cancel', simple(cancelSchedule));
// Asking the provider about a real post stays closed with the other live operations.
scheduleRoutes.post('/schedules/:id/reconcile', change((run, id, body) => reconcileSchedule(run, id, body, new MetaProvider())));

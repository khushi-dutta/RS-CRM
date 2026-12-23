import { Router, RequestHandler } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth';
import { authorized, requireScope } from '../services/access';
import { cancelEmail, createEmail, dryRunEmail, duplicateEmail, editEmail, emailMetrics, emailQuery, emailStatus, getEmail, listEmails, listRecipients,
  prepareRecipients, previewEmail, previewQuery, recipientQuery, submitEmail, testEmail } from '../services/emails';
import { receiveEvents } from '../services/provider-events';
import { unsubscribe } from '../services/unsubscribe';
import { emailConfig } from '../config/email';
import { failure, safeError } from '../utils/errors';
import { uuid, validate } from '../validation/common';
import { route, scope } from './discounts';

export const emailRoutes = Router();
emailRoutes.get('/emails', route(emailQuery, 'MARKETING_VIEW', false, listEmails));
emailRoutes.post('/emails', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => createEmail(ctx, body), 201));
emailRoutes.get('/emails/metrics', route(scope, 'MARKETING_VIEW', false, emailMetrics));
emailRoutes.get('/emails/configuration', route(scope, 'MARKETING_VIEW', false, async () => emailStatus()));
emailRoutes.get('/emails/:id', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => getEmail(ctx, id)));
emailRoutes.patch('/emails/:id', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => editEmail(ctx, id, body)));
emailRoutes.post('/emails/:id/duplicate', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => duplicateEmail(ctx, id, body), 201));
emailRoutes.get('/emails/:id/recipients', route(recipientQuery, 'MARKETING_VIEW', false, (ctx, q, id) => listRecipients(ctx, id, q)));
emailRoutes.post('/emails/:id/recipients', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => prepareRecipients(ctx, id, body)));
emailRoutes.get('/emails/:id/preview', route(previewQuery, 'MARKETING_VIEW', false, (ctx, q, id) => previewEmail(ctx, id, q)));
emailRoutes.post('/emails/:id/submit', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => submitEmail(ctx, id, body)));
emailRoutes.post('/emails/:id/cancel', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => cancelEmail(ctx, id, body)));
emailRoutes.post('/emails/:id/test', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => testEmail(ctx, id, body)));
// Each recipient has its own transaction, so access is checked again for every one. The mode is not a parameter.
emailRoutes.post('/emails/:id/dry-run', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { user } = req;
    if (!user) throw failure('PERMISSION_DENIED');
    if (!req.is('application/json')) throw failure('INVALID_REQUEST');
    const { scopeId } = validate(scope, req.query);
    const data = await dryRunEmail(work => authorized(user, 'MARKETING_MANAGE', async ctx => {
      await requireScope(ctx, scopeId);
      return work(ctx);
    }), validate(uuid, req.params.id), req.body);
    res.json({ success: true, data });
  } catch (error) { next(safeError(error)); }
});

const open = (work: RequestHandler): RequestHandler => async (req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  try { await work(req, res, next); } catch (error) { next(safeError(error)); }
};
export const publicEmailRoutes = Router();
// Opening a link never changes anything, because mail scanners open links. It leads to the confirmation page.
publicEmailRoutes.get('/public/unsubscribe/:token', open((req, res) => {
  const { appUrl } = emailConfig();
  if (!appUrl || !/^[\w-]{64}$/.test(req.params.token)) throw failure('INVALID_TOKEN');
  res.redirect(303, appUrl + '/unsubscribe#' + req.params.token);
}));
// One-click requests of mail programs (RFC 8058). The answer is never a redirect.
publicEmailRoutes.post('/public/unsubscribe/:token', open(async (req, res) => { res.json({ success: true, data: await unsubscribe(req.params.token) }); }));
// The confirmation page sends the token in the body, which keeps it out of the request log.
publicEmailRoutes.post('/public/unsubscribe', open(async (req, res) => { res.json({ success: true, data: await unsubscribe(req.body?.token) }); }));
publicEmailRoutes.post('/webhooks/sendgrid/:account', open(async (req, res) => {
  const data = await receiveEvents(req.params.account, { signature: req.get('X-Twilio-Email-Event-Webhook-Signature'),
    timestamp: req.get('X-Twilio-Email-Event-Webhook-Timestamp') }, (req as { rawBody?: unknown }).rawBody);
  res.json({ success: true, data });
}));

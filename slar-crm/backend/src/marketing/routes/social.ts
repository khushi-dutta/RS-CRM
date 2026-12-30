import { Router, RequestHandler } from 'express';
import multer from 'multer';
import { AuthenticatedRequest } from '../../middlewares/auth';
import { authorized, Permission, requireScope } from '../services/access';
import type { Run } from '../services/emails';
import { connectAccounts, disconnectAccount, finishSignIn, listAccounts, metaConnectionContext, socialStatus, startConnection } from '../services/social-accounts';
import { maxImageBytes } from '../services/social-image';
import { addMedia, getMedia, listMedia, mediaBytes, mediaQuery } from '../services/social-media';
import { cancelPost, createPost, duplicatePost, editPost, getPost, listPosts, postMetrics, postQuery, previewPost, submitPost } from '../services/social-posts';
import { dryRunPost, manualEligibility, manualPublication, reconcileManual } from '../services/social-publishing';
import { challenge, receiveNotice } from '../services/social-webhook';
import { failure, safeError } from '../utils/errors';
import { uuid, validate } from '../validation/common';
import { route, scope } from './discounts';

// For work that spans several transactions. Access and scope are checked again in every one.
const steps = (permission: Permission, work: (run: Run, req: AuthenticatedRequest) => Promise<unknown>, status = 200, json = true): RequestHandler => async (req: AuthenticatedRequest, res, next) => {
  try {
    const { user } = req;
    if (!user) throw failure('PERMISSION_DENIED');
    if (json && !req.is('application/json')) throw failure('INVALID_REQUEST');
    const { scopeId } = validate(scope, req.query);
    const run: Run = part => authorized(user, permission, async ctx => { await requireScope(ctx, scopeId); return part(ctx); });
    res.status(status).json({ success: true, data: await work(run, req) });
  } catch (error) { next(safeError(error)); }
};
const read = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxImageBytes, files: 1, fields: 1, fieldSize: 5000, parts: 3 } }).single('image');
const receive: RequestHandler = (req: AuthenticatedRequest, res, next) => {
  const { user } = req;
  // Nothing is read into memory for a caller without access.
  Promise.resolve().then(() => { if (!user) throw failure('PERMISSION_DENIED'); return authorized(user, 'MARKETING_MANAGE', ctx => requireScope(ctx, validate(scope, req.query).scopeId)); })
    .then(() => read(req, res, (error: unknown) => next(error ? failure((error as { code?: string }).code === 'LIMIT_FILE_SIZE' ? 'PAYLOAD_TOO_LARGE' : 'INVALID_REQUEST') : undefined)),
      error => next(safeError(error)));
};

export const socialRoutes = Router();
socialRoutes.get('/social/configuration', route(scope, 'MARKETING_VIEW', false, async ctx => socialStatus(ctx)));
socialRoutes.get('/social/accounts', route(scope, 'MARKETING_VIEW', false, listAccounts));
socialRoutes.post('/social/accounts/connect', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => startConnection(metaConnectionContext(ctx), body), 201));
socialRoutes.post('/social/accounts/callback', steps('MARKETING_MANAGE', (run, req) => finishSignIn(work => run(ctx => work(metaConnectionContext(ctx))), req.body)));
socialRoutes.post('/social/accounts', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => connectAccounts(metaConnectionContext(ctx), body), 201));
socialRoutes.post('/social/accounts/:id/disconnect', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => disconnectAccount(ctx, id, body)));

socialRoutes.get('/social/media', route(mediaQuery, 'MARKETING_VIEW', false, listMedia));
socialRoutes.post('/social/media', receive, steps('MARKETING_MANAGE', (run, req) => addMedia(run, req.file, { ...req.body }), 201, false));
socialRoutes.get('/social/media/:id/image', async (req: AuthenticatedRequest, res, next) => {
  try {
    const { user } = req;
    if (!user) throw failure('PERMISSION_DENIED');
    const { scopeId } = validate(scope, req.query);
    const id = validate(uuid, req.params.id);
    const row = await authorized(user, 'MARKETING_VIEW', async ctx => { await requireScope(ctx, scopeId); return getMedia(ctx, id); });
    const data = await mediaBytes(row);
    res.set({ 'Content-Type': row.mimeType, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(data);
  } catch (error) { next(safeError(error)); }
});

socialRoutes.get('/social/posts', route(postQuery, 'MARKETING_VIEW', false, listPosts));
socialRoutes.post('/social/posts', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => createPost(ctx, body), 201));
socialRoutes.get('/social/posts/metrics', route(scope, 'MARKETING_VIEW', false, postMetrics));
socialRoutes.get('/social/posts/:id', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => getPost(ctx, id)));
socialRoutes.patch('/social/posts/:id', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => editPost(ctx, id, body)));
socialRoutes.post('/social/posts/:id/duplicate', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => duplicatePost(ctx, id, body), 201));
socialRoutes.get('/social/posts/:id/preview', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => previewPost(ctx, id)));
socialRoutes.post('/social/posts/:id/submit', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => submitPost(ctx, id, body)));
socialRoutes.post('/social/posts/:id/cancel', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => cancelPost(ctx, id, body)));
socialRoutes.get('/social/posts/:id/manual', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => manualEligibility(ctx, id)));
socialRoutes.post('/social/posts/:id/manual', steps('MARKETING_MANAGE', (run, req) => manualPublication(run, validate(uuid, req.params.id), req.body)));
socialRoutes.post('/social/posts/:id/manual/reconcile', steps('MARKETING_MANAGE', (run, req) => reconcileManual(run, validate(uuid, req.params.id), req.body)));
// Simulation always uses the synthetic provider.
socialRoutes.post('/social/posts/:id/dry-run', steps('MARKETING_MANAGE', (run, req) => dryRunPost(run, validate(uuid, req.params.id), req.body)));

export const publicSocialRoutes = Router();
publicSocialRoutes.get('/webhooks/meta', (req, res, next) => {
  try { res.set('Cache-Control', 'no-store').type('text/plain').send(challenge(req.query)); } catch (error) { next(safeError(error)); }
});
publicSocialRoutes.post('/webhooks/meta', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store').json({ success: true, data: await receiveNotice(req.get('X-Hub-Signature-256'), (req as { rawBody?: unknown }).rawBody) });
  } catch (error) { next(safeError(error)); }
});

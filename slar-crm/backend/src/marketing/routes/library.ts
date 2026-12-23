import { Router } from 'express';
import { route, scope } from './discounts';
import { audiencePreviewQuery, audienceQuery, createAudience, editAudience, getAudience, listAudiences, previewAudience } from '../services/audiences';
import { changeConsent, getConsent, listConsents } from '../services/consent-records';
import { archiveTemplate, createTemplate, duplicateTemplate, getTemplate, listTemplates, previewTemplate, reviseTemplate, templateQuery } from '../services/templates';
import { Context } from '../services/access';
import { validate } from '../validation/common';

export const libraryRoutes = Router();
libraryRoutes.get('/audiences', route(audienceQuery, 'MARKETING_VIEW', false, listAudiences));
libraryRoutes.post('/audiences', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => createAudience(ctx, body), 201));
libraryRoutes.post('/audiences/preview', route(audiencePreviewQuery, 'MARKETING_VIEW', true,
  (ctx, q, _id, body) => previewAudience(ctx, q, { filters: body })));
libraryRoutes.get('/audiences/:id', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => getAudience(ctx, id)));
libraryRoutes.patch('/audiences/:id', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => editAudience(ctx, id, body)));
libraryRoutes.get('/audiences/:id/preview', route(audiencePreviewQuery, 'MARKETING_VIEW', false,
  (ctx, q, id) => previewAudience(ctx, q, { audienceId: id })));

// Search takes a JSON body so that email addresses stay out of URLs and access logs.
libraryRoutes.post('/consents/search', route(scope, 'MARKETING_VIEW', true, (ctx, _q, _id, body) => listConsents(ctx, body)));
libraryRoutes.post('/consents', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => changeConsent(ctx, body)));
libraryRoutes.get('/consents/:id', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => getConsent(ctx, id)));

libraryRoutes.get('/templates', route(templateQuery, 'MARKETING_VIEW', false, listTemplates));
libraryRoutes.post('/templates', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, _id, body) => createTemplate(ctx, body), 201));
libraryRoutes.post('/templates/preview', route(scope, 'MARKETING_VIEW', true, (ctx, _q, _id, body) => previewTemplate(ctx, body)));
libraryRoutes.get('/templates/:id', route(scope, 'MARKETING_VIEW', false, (ctx, _q, id) => getTemplate(ctx, id)));
libraryRoutes.patch('/templates/:id', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => reviseTemplate(ctx, id, body)));
libraryRoutes.post('/templates/:id/duplicate', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => duplicateTemplate(ctx, id, body), 201));
libraryRoutes.post('/templates/:id/archive', route(scope, 'MARKETING_MANAGE', true, (ctx, _q, id, body) => archiveTemplate(ctx, id, body)));

libraryRoutes.get('/library/metrics', route(scope, 'MARKETING_VIEW', false, async (ctx: Context) => {
  const { scopeId } = ctx;
  const { total } = await listTemplates(ctx, validate(templateQuery, { scopeId }));
  return { audiences: await ctx.tx.marketingAudience.count({ where: { scopeId } }), templates: total,
    consents: await ctx.tx.marketingConsent.count({ where: { scopeId, channel: 'EMAIL', status: 'GRANTED' } }) };
}));

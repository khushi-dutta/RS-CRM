import { RequestHandler, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { AuthenticatedRequest } from '../../middlewares/auth';
import { authorized, requireScope } from '../services/access';
import { analytics, analyticsCsv, analyticsQuery, scheduleAnalytics } from '../services/studio-analytics';
import { studioBrand, studioPreview, saveStudio, submitStudio } from '../services/studio';
import { prepareGeneration, generateVariations, MockDraftProvider, studioAiStatus } from '../services/studio-ai';
import { failure, safeError } from '../utils/errors';
import { validate } from '../validation/common';
import { route, scope } from './discounts';

export const studioRoutes = Router();
studioRoutes.get('/studio/brand', route(scope,'MARKETING_VIEW',false,studioBrand));
studioRoutes.post('/studio/preview', route(scope,'MARKETING_VIEW',true,(ctx,_q,_id,body)=>studioPreview(ctx,body)));
studioRoutes.post('/studio/save', route(scope,'MARKETING_MANAGE',true,(ctx,_q,_id,body)=>saveStudio(ctx,body),201));
studioRoutes.post('/studio/:id/submit', route(scope,'MARKETING_MANAGE',true,(ctx,_q,id,body)=>submitStudio(ctx,id,body)));
studioRoutes.get('/studio/ai/status', route(scope,'MARKETING_VIEW',false,async()=>studioAiStatus()));
const limiter = rateLimit({ windowMs:60000,max:6, keyGenerator:req => 'studio:' + ((req as AuthenticatedRequest).user?.id ?? 'anonymous'),
  standardHeaders:true,legacyHeaders:false,message:{success:false,error:{code:'TOO_MANY_REQUESTS',message:'Too many AI draft requests'}} });
const generate: RequestHandler = async (req: AuthenticatedRequest,res,next) => {
  try {
    if (!req.user) throw failure('PERMISSION_DENIED');
    if (!req.is('application/json')) throw failure('INVALID_REQUEST');
    const { scopeId } = validate(scope,req.query);
    const identity = req.user;
    const prepare = () => authorized(identity,'MARKETING_MANAGE',async ctx=>{
      await requireScope(ctx,scopeId); return prepareGeneration(ctx,req.body);
    });
    const first = await prepare();
    const data = await generateVariations(first.brief,new MockDraftProvider());
    const latest = await prepare();
    if (JSON.stringify(first) !== JSON.stringify(latest)) throw failure('STALE_REVISION');
    res.json({success:true,data});
  } catch(error) { next(safeError(error)); }
};
studioRoutes.post('/studio/ai/generate',limiter,generate);
studioRoutes.get('/analytics',route(analyticsQuery,'MARKETING_VIEW',false,analytics));
studioRoutes.get('/analytics/schedules', route(analyticsQuery, 'MARKETING_VIEW', false, scheduleAnalytics));
studioRoutes.get('/analytics/export',route(analyticsQuery,'MARKETING_VIEW',false,async(ctx,q)=>({csv:await analyticsCsv(ctx,q)})));

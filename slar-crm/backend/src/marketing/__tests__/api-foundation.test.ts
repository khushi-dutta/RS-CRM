import request from 'supertest';
import { randomUUID } from 'crypto';
import { JwtPayload, UserRole } from '@slar-crm/shared';
import { MarketingConsentStatus } from '@prisma/client';
import { app } from '../../index';
import { prisma } from '../../lib/clients';
import { generateAccessToken } from '../../utils/jwt';
import { authorized, Context, requireScope } from '../services/access';
import { provisionScope } from '../services/audit';
import { evaluateConsent, requireConsent } from '../services/consent';
import { requireApproval } from '../services/approval-guard';

const database = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const prefix = '/api/marketing';
const dealerA = randomUUID();
const dealerB = randomUUID();
const dealerC = randomUUID();
const scopeA = 'dealer:' + dealerA;
const scopeB = 'dealer:' + dealerB;
const scopeC = 'dealer:' + dealerC;
const actor = (role: UserRole, dealerId: string | null = null): JwtPayload =>
  ({ id: randomUUID(), role, dealerId, name: 'Test', zoneId: null });
const admin = actor(UserRole.ADMIN);
const a = actor(UserRole.DEALER_ADMIN, dealerA);
const b = actor(UserRole.DEALER_ADMIN, dealerB);
const c = actor(UserRole.DEALER_ADMIN, dealerC);
const employee = actor(UserRole.CALLING_STAFF);
const reviewer = actor(UserRole.DEALER_ADMIN, dealerA);
const people = [admin, a, b, c, employee, reviewer];
const bearer = (user: JwtPayload) => 'Bearer ' + generateAccessToken(user);
const get = (path: string, user = a) => request(app).get(prefix + path).set('Authorization', bearer(user));
const provision = (user: JwtPayload) => request(app).post(prefix + '/scopes').set('Authorization', bearer(user));
const access = <T>(fn: (ctx: Context) => Promise<T>) => authorized(a, 'MARKETING_VIEW', fn);
const dealers = [dealerA, dealerB, dealerC];
const initial = { enabled: process.env.MARKETING_ENABLED, ids: process.env.MARKETING_DEALER_IDS };

database('Marketing foundation on PostgreSQL', () => {
  let createdCompany = false;
  beforeAll(async () => {
    process.env.MARKETING_ENABLED = 'true';
    process.env.MARKETING_DEALER_IDS = dealers.join(',');
    await prisma.dealer.createMany({ data: dealers.map(id => ({
      id, companyName: id, contactName: 'Test', email: id + '@example.invalid', address: 'Test', phone: '0000000000',
    })) });
    await prisma.user.createMany({ data: people.map(({ id, dealerId, role }) => ({
      id, dealerId, role, name: 'Test', email: id + '@example.invalid', password: 'no-login',
    })) });
    if (!await prisma.marketingScope.findUnique({ where: { id: 'company' } })) {
      await provision(admin).expect(201);
      createdCompany = true;
    }
    await provision(a).expect(201);
    await provision(b).expect(201);
  }, 30000);

  afterAll(async () => {
    for (const [key, value] of Object.entries({ MARKETING_ENABLED: initial.enabled, MARKETING_DEALER_IDS: initial.ids })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const ids = people.map(user => user.id);
    await prisma.marketingAuditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.marketingScope.deleteMany({ where: { id: { in: [scopeA, scopeB, scopeC, ...(createdCompany ? ['company'] : [])] } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.dealer.deleteMany({ where: { id: { in: dealers } } });
    await prisma.$disconnect();
  }, 20000);

  test('disabled mode has no provisioning side effects', async () => {
    delete process.env.MARKETING_ENABLED;
    try {
      await request(app).get('/health').expect(200);
      const response = await get('/capabilities').expect(200);
      expect(response.body.data).toMatchObject({ enabled: false, authorized: false, operations: [] });
      await get('/me').expect(503);
      await provision(c).expect(503);
      expect(await prisma.marketingScope.count({ where: { id: scopeC } })).toBe(0);
    } finally { process.env.MARKETING_ENABLED = 'true'; }
  });

  test('anonymous requests require existing authentication', async () => {
    await request(app).get(prefix + '/capabilities').expect(401);
    await request(app).post(prefix + '/scopes').expect(401);
  });

  test('only foundation operations are available even if provider switches are requested', async () => {
    const keys = ['MARKETING_EMAIL_ENABLED', 'MARKETING_SOCIAL_ENABLED', 'MARKETING_AI_ENABLED'];
    const saved = keys.map(key => process.env[key]);
    try {
      for (const key of keys) process.env[key] = 'true';
      const { body } = await get('/capabilities', admin).expect(200);
      expect(body.data).toMatchObject({
        authorized: true, enabled: true, available: { email: false, social: false, ai: false },
        operations: ['me', 'scopes', 'provisionScope', 'auditLogs'],
      });
      expect(JSON.stringify(body)).not.toContain(dealerA);
      await request(app).post(prefix + '/publish').set('Authorization', bearer(admin)).expect(404);
      await request(app).delete(prefix + '/audit-logs').set('Authorization', bearer(admin)).expect(404);
    } finally {
      keys.forEach((key, index) => {
        const value = saved[index];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      });
    }
  });

  test('invalid JSON never echoes body fragments', async () => {
    const response = await provision(a).type('json').send('{"private":bad}').expect(400);
    expect(response.text).not.toContain('private');
  });

  test('company admin sees only company and no publishing operations', async () => {
    expect((await get('/scopes', admin).expect(200)).body.data).toEqual([{ id: 'company' }]);
    const me = (await get('/me', admin).expect(200)).body.data;
    expect(me.permissions).toEqual(['MARKETING_VIEW', 'MARKETING_MANAGE', 'MARKETING_VIEW_AUDIT']);
    await expect(authorized(admin, 'MARKETING_PUBLISH', async () => true)).rejects.toMatchObject({ statusCode: 403 });
    await get('/audit-logs?scopeId=' + scopeA, admin).expect(403);
  });

  test('employee cannot manage, provision or read audit', async () => {
    expect((await get('/capabilities', employee)).body.data.authorized).toBe(false);
    await get('/me', employee).expect(403);
    await get('/audit-logs?scopeId=company', employee).expect(403);
    await provision(employee).expect(403);
  });

  test('policy opt-in required, even for an authenticated dealer admin', async () => {
    try {
      for (const ids of ['', dealerB, dealerA + ',*']) {
        process.env.MARKETING_DEALER_IDS = ids;
        await get('/scopes').expect(403);
        await provision(a).expect(403);
      }
    } finally { process.env.MARKETING_DEALER_IDS = dealers.join(','); }
  });

  test('stale identity assignment cannot assume another scope', async () => {
    await get('/me', { ...a, dealerId: dealerB }).expect(403);
    await get('/me', { ...employee, role: UserRole.ADMIN }).expect(403);
  });

  test('dealer lists are isolated and foreign audit reads are denied', async () => {
    for (const [user, own, other] of [[a, scopeA, scopeB], [b, scopeB, scopeA]] as const) {
      expect((await get('/scopes', user)).body.data).toEqual([{ id: own }]);
      await get('/audit-logs?scopeId=' + other, user).expect(403);
      await get('/audit-logs?scopeId=company', user).expect(403);
      const logs = (await get('/audit-logs?scopeId=' + own + '&limit=1', user).expect(200)).body.data;
      expect(logs.items).toHaveLength(1);
      expect(logs.items[0]).toMatchObject({ actorId: user.id, entityId: own,
        action: 'SCOPE_PROVISIONED', changes: { ownership: 'DEALER' } });
      expect((await get('/audit-logs?scopeId=' + own + '&page=2', user)).body.data.items).toEqual([]);
    }
  });

  test.each(['role', 'userId', 'dealerId', 'scopeId', 'createdBy', 'status', 'reviewerId',
    'reviewedAt', 'providerId', 'completedAt', 'changes'])('reject injected field %s', async field => {
    await provision(a).send({ [field]: 'spoof' }).expect(400);
  });

  test.each(['', 'scopeId=bad', 'scopeId=company&limit=101', 'scopeId=company&page=0',
    'scopeId=company&scopeId=company', 'scopeId=company&action=UNKNOWN',
    'scopeId=company&from=yesterday', 'scopeId=company&include=actor'])('invalid query %s', async query => {
    await get('/audit-logs?' + query, admin).expect(400);
  });

  test('forced rollback removes both scope and log', async () => {
    await expect(authorized(c, 'MARKETING_MANAGE', async ctx => {
      await provisionScope(ctx);
      throw new Error('test rollback');
    })).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(await prisma.marketingScope.count({ where: { id: scopeC } })).toBe(0);
    expect(await prisma.marketingAuditLog.count({ where: { scopeId: scopeC } })).toBe(0);
  });

  test('concurrent provisioning produces one commit and one conflict', async () => {
    const results = await Promise.all([provision(c), provision(c)]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.marketingAuditLog.count({ where: { scopeId: scopeC } })).toBe(1);
  });

  test('scope guard rejects other dealers', async () => {
    await expect(access(ctx => requireScope(ctx, scopeB))).rejects.toMatchObject({ code: 'SCOPE_DENIED' });
  });

  // Exercise the real guards while discarding all scenario rows, including approved history.
  function scenario(name: string, fn: (ctx: Context) => Promise<void>) {
    test(name, async () => {
      let complete = false;
      let problem: unknown;
      await expect(access(async ctx => {
        try { await fn(ctx); complete = true; } catch (error) { problem = error; }
        throw new Error('rollback');
      })).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
      if (problem) throw problem;
      expect(complete).toBe(true);
    }, 15000);
  }

  for (const status of Object.values(MarketingConsentStatus)) {
    scenario('consent ' + status, async ctx => {
      const email = 'case@example.invalid';
      await ctx.tx.marketingConsent.create({ data: {
        scopeId: scopeA, email, status, source: 'synthetic',
        grantedAt: status === 'GRANTED' ? new Date() : null,
        withdrawnAt: ['WITHDRAWN', 'UNSUBSCRIBED'].includes(status) ? new Date() : null,
      } });
      const results = await evaluateConsent(ctx, { scopeId: scopeA, channel: 'EMAIL',
        emails: [' CASE@EXAMPLE.INVALID ', 'missing@example.invalid', email] });
      expect(results.map(r => r.allowed)).toEqual([status === 'GRANTED', false, status === 'GRANTED']);
      expect(results[1].status).toBe('MISSING');
      await expect(requireConsent(ctx, scopeA, email, 'FACEBOOK')).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    });
  }

  scenario('current suppression overrides stale grant and foreign consent', async ctx => {
    const email = 'stale@example.invalid';
    const data = { email, source: 'test', grantedAt: new Date(), status: 'GRANTED' as const };
    await ctx.tx.marketingConsent.create({ data: { ...data, scopeId: scopeB } });
    await expect(requireConsent(ctx, scopeA, email, 'EMAIL')).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });
    const row = await ctx.tx.marketingConsent.create({ data: { ...data, scopeId: scopeA } });
    await requireConsent(ctx, scopeA, email, 'EMAIL');
    await ctx.tx.marketingConsent.update({ where: { id: row.id }, data: { status: 'SUPPRESSED' } });
    await expect(requireConsent(ctx, scopeA, email, 'EMAIL')).rejects.toMatchObject({ code: 'SUPPRESSED' });
  });

  async function draft(ctx: Context, promotionId?: string) {
    const owner = { scopeId: scopeA, createdBy: a.id };
    const campaign = await ctx.tx.marketingCampaign.create({ data: {
      ...owner, name: 'Test', status: 'APPROVED', promotionId,
    } });
    const content = await ctx.tx.marketingContent.create({ data: {
      ...owner, campaignId: campaign.id, channel: 'EMAIL', status: 'APPROVED',
    } });
    return { scopeId: scopeA, campaignId: campaign.id, campaignRevision: 1, contentId: content.id, contentRevision: 1 };
  }

  async function approve(ctx: Context, args: Awaited<ReturnType<typeof draft>>) {
    const decision = { scopeId: scopeA, submittedBy: a.id, reviewerId: reviewer.id, status: 'APPROVED' as const,
      submittedAt: new Date(Date.now() - 5000), reviewedAt: new Date(), revision: 1 };
    await ctx.tx.marketingApproval.createMany({ data: [
      { ...decision, campaignId: args.campaignId }, { ...decision, contentId: args.contentId },
    ] });
  }

  scenario('exact campaign and content approval required', async ctx => {
    const args = await draft(ctx);
    await expect(requireApproval(ctx, args)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    await approve(ctx, args);
    await requireApproval(ctx, args);
    await expect(requireApproval(ctx, { ...args, scopeId: scopeB })).rejects.toMatchObject({ code: 'SCOPE_DENIED' });
    await expect(requireApproval(ctx, { ...args, campaignRevision: 2 })).rejects.toMatchObject({ code: 'STALE_REVISION' });
    await expect(requireApproval(ctx, { ...args, contentRevision: 2 })).rejects.toMatchObject({ code: 'STALE_REVISION' });
    const other = await draft(ctx);
    await expect(requireApproval(ctx, { ...args, campaignId: other.campaignId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await ctx.tx.marketingContent.create({ data: {
      campaignId: args.campaignId, scopeId: scopeA, createdBy: a.id, channel: 'EMAIL', revision: 2,
    } });
    await expect(requireApproval(ctx, args)).rejects.toMatchObject({ code: 'STALE_REVISION' });
  });

  for (const status of ['REJECTED', 'CANCELLED', 'PENDING'] as const) {
    scenario('later ' + status + ' overrides earlier approval', async ctx => {
      const args = await draft(ctx);
      await approve(ctx, args);
      await ctx.tx.marketingApproval.create({ data: {
        scopeId: scopeA, contentId: args.contentId, submittedBy: a.id, reviewerId: reviewer.id, status,
        submittedAt: new Date(Date.now() - 1000), reviewedAt: new Date(), revision: 1,
      } });
      await expect(requireApproval(ctx, args)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    });
  }

  scenario('a foreign reviewer cannot supply dealer approval', async ctx => {
    const args = await draft(ctx);
    await approve(ctx, args);
    await ctx.tx.marketingApproval.updateMany({
      where: { scopeId: scopeA, campaignId: args.campaignId }, data: { reviewerId: b.id },
    });
    await expect(requireApproval(ctx, args)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
  });

  test('guard holds the campaign lock against concurrent cancellation', async () => {
    const args = await access(async ctx => {
      const row = await draft(ctx);
      await approve(ctx, row);
      return row;
    });
    const where = { scopeId: scopeA, id: args.campaignId };
    try {
      await access(async ctx => {
        await requireApproval(ctx, args);
        await expect(prisma.$transaction(async tx => {
          await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
          await tx.$executeRaw`UPDATE "MarketingCampaign" SET status = 'CANCELLED', "cancelledAt" = now()
            WHERE "scopeId" = ${scopeA} AND id = ${args.campaignId}`;
        })).rejects.toMatchObject({ code: 'P2010', meta: { code: '55P03' } });
      });
      await prisma.marketingCampaign.update({ where, data: { status: 'CANCELLED', cancelledAt: new Date() } });
      await expect(access(ctx => requireApproval(ctx, args))).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    } finally {
      await prisma.marketingApproval.deleteMany({ where: {
        scopeId: scopeA, OR: [{ campaignId: args.campaignId }, { contentId: args.contentId }],
      } });
      await prisma.marketingContent.deleteMany({ where: { scopeId: scopeA, id: args.contentId } });
      await prisma.marketingCampaign.deleteMany({ where });
    }
  }, 20000);

  scenario('expired promotion blocks otherwise approved content', async ctx => {
    const promotion = await ctx.tx.marketingPromotion.create({ data: {
      scopeId: scopeA, createdBy: a.id, name: 'Expired', discountType: 'FIXED', discountValue: '10.00',
      status: 'ACTIVE', startsAt: new Date(0), expiresAt: new Date(1000),
    } });
    const args = await draft(ctx, promotion.id);
    await approve(ctx, args);
    await expect(requireApproval(ctx, args)).rejects.toMatchObject({ code: 'PROMOTION_EXPIRED' });
  });
});

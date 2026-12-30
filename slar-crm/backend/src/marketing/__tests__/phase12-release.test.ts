import { prisma } from '../../lib/clients';
import { stopAutomation } from '../services/schedules';
import { analyticsCsv, analyticsQuery } from '../services/studio-analytics';
import { scheduleFixture } from './schedule-fixture';

const fixture = scheduleFixture();
const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;

db('Phase 12 release boundaries', () => {
  beforeAll(fixture.start, 30000);
  beforeEach(() => fixture.on());
  afterAll(fixture.stop, 30000);

  test('AI rate limits are per authorized user and generation leaves campaign state unchanged', async () => {
    fixture.on({ MARKETING_AI_ENABLED: 'true', MARKETING_AI_MOCK: 'true' });
    const input = { channel: 'EMAIL', language: 'hi', tone: 'WARM', length: 'SHORT', audience: 'GENERAL', kind: 'AWARENESS' };
    const count = () => prisma.marketingCampaign.count({ where: { scopeId: fixture.scopeId } });
    const initial = await count();
    for (let i = 0; i < 6; i++) {
      const result = await fixture.api('post', 'studio/ai/generate').send(input).expect(200);
      expect(result.body.data).toMatchObject({ provider: 'MOCK', draft: true });
      expect(result.body.data.variations).toHaveLength(2);
      expect(result.body.data.variations[0].language).toBe('hi');
    }
    await fixture.api('post', 'studio/ai/generate').send(input).expect(429);
    await fixture.api('post', 'studio/ai/generate', fixture.reviewer).send(input).expect(200);
    expect(await count()).toBe(initial);
  }, 30000);

  test('the scope stop, audit records, and notifications roll back together', async () => {
    const where = { scopeId: fixture.scopeId };
    const notice = { type: 'SCHEDULE_AUTOMATION_STOPPED', entityId: fixture.scopeId };
    await expect(fixture.run()(async ctx => {
      await stopAutomation(ctx, { reason: 'Synthetic rollback verification' });
      expect(await ctx.tx.notification.count({ where: { ...notice, userId: fixture.admin.id } })).toBe(1);
      throw new Error('Synthetic transaction rollback');
    })).rejects.toBeDefined();
    expect(await prisma.marketingAutomationControl.count({ where })).toBe(0);
    expect(await prisma.marketingAuditLog.count({ where })).toBe(0);
    expect(await prisma.notification.count({ where: notice })).toBe(0);

    await fixture.run()(ctx => stopAutomation(ctx, { reason: 'Synthetic successful transaction' }));
    expect(await prisma.marketingAutomationControl.count({ where: { ...where, resumedAt: null } })).toBe(1);
    expect(await prisma.marketingAuditLog.count({ where: { ...where, action: 'SCHEDULE_AUTOMATION_STOPPED' } })).toBe(1);
    expect(await prisma.notification.count({ where: { ...notice, userId: fixture.admin.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { ...notice, userId: fixture.foreign.id } })).toBe(0);
  }, 30000);

  test('campaign CSV rejects cohorts above its limit without affecting a separate dealer', async () => {
    const count = jest.fn().mockResolvedValue(1001);
    const findMany = jest.fn();
    await expect(fixture.run()(ctx => analyticsCsv({
      ...ctx,
      tx: { ...ctx.tx, marketingCampaign: { ...ctx.tx.marketingCampaign, count, findMany } },
    }, analyticsQuery.parse({ scopeId: fixture.scopeId })))).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    expect(count).toHaveBeenCalledWith({ where: expect.objectContaining({ scopeId: fixture.scopeId }) });
    expect(findMany).not.toHaveBeenCalled();
    const separate = await fixture.api('get', 'analytics/export', fixture.foreign).expect(200);
    expect(separate.body.data.csv.trim().split('\r\n')).toHaveLength(1);
  }, 30000);
});

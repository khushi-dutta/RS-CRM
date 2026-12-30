import { prisma } from '../../lib/clients';
import { csvCell } from '../services/studio-analytics';
import { dispatch, perform } from '../services/automation';
import { MockEmailProvider } from '../services/email-provider';
import { MockSocialProvider } from '../services/social-provider';
import { notifyScheduleEvent } from '../services/studio-notifications';
import { reschedule } from '../services/schedules';
import { scheduleFixture, zone } from './schedule-fixture';

const s = scheduleFixture();
jest.setTimeout(30000);
const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const today = () => new Date().toISOString().slice(0, 10);

it('quotes CSV fields and neutralizes all spreadsheet formula prefixes', () => {
  for (const cell of ['=SUM(A1)', '+42', '-1', '@program', '\t42', '  =SUM(A1)', '\ufeff@program'])
    expect(csvCell(cell)).toBe("\"'" + cell + "\"");
  expect(csvCell('A "quoted", field')).toBe('"A ""quoted"", field"');
});

db('Scoped marketing reports and execution notifications', () => {
  beforeAll(s.start, 30000);
  beforeEach(() => s.on());
  afterAll(s.stop, 30000);

  it('filters campaigns, dates, channels and exact or unknown yearly occurrence without crossing scopes', async () => {
    const next = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const event = await s.event({ fixedAnnual: true, eventDate: new Date(next) });
    const exact = await s.draft({ name: 'Exact date', eventId: event.id, eventOccurrenceOn: next });
    const unknown = await s.draft({ name: 'Historical unknown', eventId: event.id });
    await s.draft({ name: 'Foreign campaign' }, s.foreign);
    const report = async (filters: object) => (await s.api('get', 'analytics').query({ from: today(), to: today(), ...filters }).expect(200)).body.data;
    const one = await report({ eventId: event.id, eventOccurrenceOn: next, channel: 'EMAIL' });
    expect(one.comparison.items.map((row: { id: string }) => row.id)).toEqual([exact.id]);
    expect(one.occurrences).toEqual([{ eventId: event.id, name: event.name, on: next, campaigns: 1 }]);
    expect(one.unavailable).toContain('REVENUE');
    expect((await report({ eventId: event.id, eventOccurrenceOn: 'unknown' })).comparison.items[0].id).toBe(unknown.id);
    expect((await report({ channel: 'FACEBOOK', campaignId: exact.id })).campaigns.total).toBe(0);
    expect((await report({ from: '2000-01-01', to: '2000-01-02', campaignId: exact.id })).comparison.total).toBe(0);
    await s.api('get', 'analytics', s.foreign).query({ campaignId: exact.id }).expect(404);
    await s.api('get', 'analytics', s.staff).expect(403);
    await s.api('get', 'analytics').query({ from: '2000-01-01', to: today() }).expect(400);
    const csv = (await s.api('get', 'analytics/export').query({ campaignId: exact.id }).expect(200)).body.data.csv as string;
    expect(csv).toContain(exact.id);
    expect(csv).not.toContain('Exact date');
    expect(csv).not.toContain('@example.invalid');
    expect(csv).not.toContain(unknown.id);
    await s.api('get', 'analytics/export', s.foreign).query({ campaignId: exact.id }).expect(404);
  });

  it('reports the latest attempt and the first start for the current generation only', async () => {
    const row = await s.email(['generation']);
    const plan = await s.schedule(row);
    await s.run()(ctx => reschedule(ctx, plan.id, { generation: plan.generation, runAt: s.inMinutes(45), timezone: zone }));
    const current = await s.stored(plan.id);
    const at = (delta: number) => new Date(current.runAt.getTime() + delta);
    await prisma.marketingScheduleAttempt.createMany({ data: [
      { scopeId: s.scopeId, scheduleId: plan.id, number: 1, generation: 1, startedAt: at(-60000), finishedAt: at(-59000), passed: 20, outcome: 'RETRY' },
      { scopeId: s.scopeId, scheduleId: plan.id, number: 2, generation: 2, startedAt: at(2500), finishedAt: at(3100), passed: 1, outcome: 'RETRY' },
      { scopeId: s.scopeId, scheduleId: plan.id, number: 3, generation: 2, startedAt: at(4100), finishedAt: at(5000), passed: 2, uncertain: 1, outcome: 'UNCERTAIN' },
    ] });
    const summary = await s.api('get', 'analytics/schedules').query({ campaignId: row.id, mode: 'DRY_RUN' }).expect(200);
    expect(summary.body.data.items).toMatchObject([{ id: plan.id, startDelayMs: 2500,
      latest: { number: 3, outcome: 'UNCERTAIN', passed: 2, uncertain: 1 } }]);
    expect(summary.body.data.modes).toMatchObject([{ mode: 'DRY_RUN', retries: 2 }]);
    expect((await s.api('get', 'analytics/schedules').query({ campaignId: row.id, mode: 'LIVE' }).expect(200)).body.data.total).toBe(0);
  });

  it('keeps an unclear simulation separate and notifies the authorized owner once despite replay or dismissal', async () => {
    const accounts = await s.accounts();
    const row = await s.post('FACEBOOK', accounts.FACEBOOK);
    const schedule = await s.schedule(row);
    await s.due(schedule.id);
    const queue = s.memory();
    await dispatch(queue);
    const job = queue.jobs.find(candidate => candidate.scheduleId === schedule.id)!;
    await perform(job, { email: () => new MockEmailProvider(), social: () => new MockSocialProvider('UNCERTAIN') });
    const summary = await s.api('get', 'analytics/schedules').query({ campaignId: row.id }).expect(200);
    expect(summary.body.data.items).toMatchObject([{ status: 'UNCERTAIN', mode: 'DRY_RUN', latest: { uncertain: 1 } }]);
    const delivery = await s.api('get', 'analytics').query({ campaignId: row.id, mode: 'LIVE' }).expect(200);
    expect(delivery.body.data.delivery.every((group: { records: number }) => group.records === 0)).toBe(true);
    const notice = await prisma.notification.findFirstOrThrow({ where: { entityId: schedule.id, type: 'SCHEDULE_UNCERTAIN' } });
    expect(notice.userId).toBe(s.admin.id);
    const source = await prisma.marketingAuditLog.findFirstOrThrow({ where: { entityId: schedule.id, action: 'SCHEDULE_UNCERTAIN' } });
    expect(source.actorId).toBeNull();
    await prisma.notification.delete({ where: { id: notice.id } });
    await prisma.$transaction(tx => notifyScheduleEvent(tx, source));
    expect(await prisma.notification.count({ where: { entityId: schedule.id, type: 'SCHEDULE_UNCERTAIN' } })).toBe(0);
  });
});

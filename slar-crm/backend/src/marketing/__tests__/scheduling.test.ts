import { randomUUID } from 'crypto';
import { prisma } from '../../lib/clients';
import { schedulerConfig } from '../config/scheduler';
import { stopOf } from '../services/schedule-state';
import { automationHealth, dispatch, leaseTime, perform, startAutomation } from '../services/automation';
import { localTime, toInstant } from '../services/business-time';
import { listEvents } from '../services/calendar';
import { createDiscount, editDiscount, getDiscount } from '../services/discounts';
import { EmailMessage, EmailOutcome, MockEmailProvider } from '../services/email-provider';
import { cancelEmail, duplicateEmail, getEmail } from '../services/emails';
import { cancelReminder, createReminder } from '../services/reminders';
import { cancelSchedule, createSchedule, listCandidates, listSchedules, pauseSchedule, reconcileSchedule, reschedule, resumeAutomation, resumeSchedule, stopAutomation } from '../services/schedules';
import { MockSocialProvider, Simulation } from '../services/social-provider';
import { startPublication } from '../services/social-publishing';
import { scheduleFixture, zone } from './schedule-fixture';

const s = scheduleFixture();
jest.setTimeout(30000);
const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describe('Scheduling settings and time', () => {
  test('is off by default and never uses the address of the existing queues', () => {
    expect(schedulerConfig({})).toEqual({ enabled: false, redisUrl: null, prefix: 'rscrm-marketing' });
    expect(schedulerConfig({ MARKETING_SCHEDULER_ENABLED: 'true', REDIS_URL: 'redis://127.0.0.1:1' })).toEqual({ enabled: false, redisUrl: null, prefix: 'rscrm-marketing' });
    expect(schedulerConfig({ MARKETING_ENABLED: 'true', MARKETING_SCHEDULER_ENABLED: 'true', MARKETING_REDIS_URL: 'http://x', MARKETING_QUEUE_PREFIX: 'a:b' }))
      .toEqual({ enabled: true, redisUrl: null, prefix: 'rscrm-marketing' });
    expect(startAutomation()).toBeNull();
  });
  test('converts business time without the zone of the server', () => {
    expect(toInstant('2027-10-29T09:00', zone).toISOString()).toBe('2027-10-29T03:30:00.000Z');
    expect(toInstant('2027-01-01T00:15', zone).toISOString()).toBe('2026-12-31T18:45:00.000Z');
    expect(toInstant('2027-07-01T09:00', 'America/New_York').toISOString()).toBe('2027-07-01T13:00:00.000Z');
    expect(localTime(new Date('2027-10-29T03:30:00Z'), zone)).toBe('2027-10-29T09:00');
    // Clocks skip 02:30 on 14 March 2027 in New York, and show 01:30 twice on 7 November.
    expect(() => toInstant('2027-03-14T02:30', 'America/New_York')).toThrow('runAt: INVALID');
    expect(toInstant('2027-11-07T01:30', 'America/New_York').toISOString()).toBe('2027-11-07T05:30:00.000Z');
    for (const bad of ['2027-02-30T09:00', '2027-01-01T25:00', 'x']) expect(() => toInstant(bad, zone)).toThrow('runAt: INVALID');
  });
});

db('Scheduling', () => {
  let page: Record<'FACEBOOK'|'INSTAGRAM', string>;
  beforeAll(async () => { await s.start(); s.on(); page = await s.accounts(); }, 30000);
  beforeEach(() => { s.on(); });
  afterAll(s.stop, 30000);

  const queue = s.memory();
  // Only the rows of this test, because the dispatcher looks at every scope.
  const jobsOf = async (id: string) => { queue.jobs.length = 0; await dispatch(queue); return queue.jobs.filter(j => j.scheduleId === id); };
  const work = async (id: string, providers?: Parameters<typeof perform>[1]) => { const [job] = await jobsOf(id); expect(job).toBeDefined(); await perform(job, providers); return s.read(id); };
  const post = (sim: Simulation) => { const social = new MockSocialProvider(sim); return { social, use: { email: () => new MockEmailProvider(), social: () => social } }; };
  const mail = (answer?: (m: EmailMessage) => EmailOutcome | Promise<EmailOutcome>) => { const email = new MockEmailProvider(answer); return { email, use: { email: () => email, social: () => new MockSocialProvider() } }; };

  describe('planning', () => {
    test('schedules an approved campaign for its exact revisions and recipients', async () => {
      const row = await s.email(['a', 'b']);
      const plan = await s.schedule(row);
      expect(plan).toMatchObject({ channel: 'EMAIL', simulated: true, status: 'PENDING', recipientCount: 2, timezone: zone, generation: 1, attemptCount: 0, attempts: [] });
      const kept = await s.stored(plan.id);
      expect(kept).toMatchObject({ mode: 'DRY_RUN', campaignRevision: row.revision, contentId: row.content.id, contentRevision: row.content.revision });
      expect(kept.recipientDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(await jobsOf(plan.id)).toEqual([]);
      expect(await s.deliveries(row.id)).toEqual([]);
      for (const data of [{ campaignRevision: 2 }, { recipientDigest: '0'.repeat(64) }, { mode: 'LIVE' as const }])
        await expect(prisma.marketingSchedule.update({ where: { id: plan.id }, data })).rejects.toThrow();
    });
    test('refuses what is not approved, stale, past or already executed', async () => {
      const draft = await s.draft({});
      expect(await s.codeOf(s.schedule(draft))).toBe('APPROVAL_REQUIRED');
      const row = await s.email(['a']);
      expect(await s.codeOf(s.schedule({ ...row, revision: row.revision + 1 }))).toBe('STALE_REVISION');
      expect(await s.reasonOf(s.schedule(row, -5))).toBe('runAt: PAST');
      expect(await s.reasonOf(s.schedule(row, 400 * 1440))).toBe('runAt: TOO_LATE');
      const plan = await s.schedule(row);
      await s.due(plan.id);
      expect((await work(plan.id)).status).toBe('COMPLETED');
      expect(await s.codeOf(s.schedule(row))).toBe('ALREADY_EXECUTED');
    });
    test('needs its own switch and the switch of the channel', async () => {
      const row = await s.email(['a']);
      s.settings();
      expect(await s.codeOf(s.schedule(row))).toBe('SCHEDULER_DISABLED');
      s.on({ MARKETING_EMAIL_ENABLED: 'false' });
      expect(await s.codeOf(s.schedule(row))).toBe('EMAIL_DISABLED');
      const p = await (s.on(), s.post('FACEBOOK', page.FACEBOOK));
      s.on({ MARKETING_SOCIAL_ENABLED: 'false' });
      expect(await s.codeOf(s.schedule(p))).toBe('SOCIAL_DISABLED');
    });
    test('has no field, header or address that selects live execution', async () => {
      const row = await s.email(['a']);
      const body = { campaignId: row.id, ...s.v(row), runAt: s.inMinutes(60) };
      for (const extra of [{ mode: 'LIVE' }, { dryRun: false }, { live: true }]) await s.api('post', 'schedules').send({ ...body, ...extra }).expect(400);
      const { body: made } = await s.api('post', 'schedules').set('X-Mode', 'LIVE').send(body).expect(201);
      expect((await s.stored(made.data.id)).mode).toBe('DRY_RUN');
    });
    test('allows one open schedule for a campaign, also for simultaneous requests', async () => {
      const row = await s.email(['a']);
      const results = await Promise.all([1, 2, 3, 4].map(i => s.codeOf(s.schedule(row, 60 + i))));
      expect(results.filter(r => r === 'none')).toHaveLength(1);
      expect(results.filter(r => ['DUPLICATE','DATABASE_CONFLICT'].includes(r))).toHaveLength(3);
      expect(await s.codeOf(s.schedule(row))).toBe('DUPLICATE');
    });
    test('checks the offer at the planned time', async () => {
      const [from, to] = [new Date(Date.now() + 2 * 3600000), new Date(Date.now() + 5 * 3600000)];
      const row = await s.email(['a'], { promotionId: (await s.offer(from, to)).id });
      expect(await s.codeOf(s.schedule(row, 60))).toBe('PROMOTION_EXPIRED');
      expect(await s.codeOf(s.schedule(row, 600))).toBe('PROMOTION_EXPIRED');
      expect((await s.schedule(row, 180)).status).toBe('PENDING');
    });
    test('refuses a destination whose access ends before the planned time', async () => {
      const row = await s.post('FACEBOOK', page.FACEBOOK);
      const { tokenExpiresAt } = await prisma.marketingSocialAccount.findUniqueOrThrow({ where: { id: page.FACEBOOK } });
      await prisma.marketingSocialAccount.update({ where: { id: page.FACEBOOK }, data: { tokenExpiresAt: new Date(Date.now() + 1800000) } });
      expect(await s.codeOf(s.schedule(row, 60))).toBe('ACCOUNT_UNAVAILABLE');
      const plan = await s.schedule(row, 10);
      await prisma.marketingSocialAccount.update({ where: { id: page.FACEBOOK }, data: { tokenExpiresAt: new Date(Date.now() - 1000) } });
      await s.due(plan.id);
      const { social, use } = post('SUCCESS');
      expect(await work(plan.id, use)).toMatchObject({ status: 'FAILED', errorCode: 'ACCOUNT_UNAVAILABLE' });
      expect(social.calls).toEqual([]);
      await prisma.marketingSocialAccount.update({ where: { id: page.FACEBOOK }, data: { tokenExpiresAt } });
    });
    test('keeps companies and dealers apart', async () => {
      const row = await s.email(['a']);
      const plan = await s.schedule(row);
      expect(await s.codeOf(s.schedule(row, 60, s.foreign))).toBe('NOT_FOUND');
      await s.api('get', 'schedules/' + plan.id, s.foreign).expect(404);
      for (const path of ['pause','cancel']) await s.api('post', 'schedules/' + plan.id + '/' + path, s.foreign).send({ generation: 1, ...(path === 'cancel' ? { reason: 'x' } : {}) }).expect(404);
      await s.api('get', 'schedules', s.foreign).query({ scopeId: s.scopeId }).expect(res => { if (res.status < 400) throw new Error('open'); });
      expect((await s.api('get', 'schedules', s.foreign).expect(200)).body.data.total).toBe(0);
      await s.api('get', 'schedules', s.staff).expect(403);
      await s.api('post', 'schedules/stop', s.staff).send({ reason: 'x' }).expect(403);
    });
  });

  describe('events', () => {
    const date = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    test('a yearly event needs a chosen year, and both dates of the next year are offered', async () => {
      const day = date(20);
      const yearly = await s.event({ fixedAnnual: true, eventDate: new Date(day) });
      const next = String(Number(day.slice(0, 4)) + 1) + day.slice(4);
      const shown = await s.run()(ctx => listEvents(ctx, { scopeId: s.scopeId, from: day, to: next > date(385) ? date(385) : next, page: 1, limit: 100, sort: 'asc' }, false));
      expect(shown.items.filter(i => i.id === yearly.id).map(i => i.on)).toEqual([day, next]);
      const none = await s.email(['a'], { eventId: yearly.id });
      expect(none.eventOccurrenceOn).toBeNull();
      expect(await s.codeOf(s.schedule(none))).toBe('OCCURRENCE_REQUIRED');
      const later = await s.email(['a'], { eventId: yearly.id, eventOccurrenceOn: next });
      expect(later.eventOccurrenceOn).toBe(next);
      // The later year must not be sent for this year's date.
      expect(await s.reasonOf(s.schedule(later, 60))).toBe('runAt: OUTSIDE_EVENT');
      const now = await s.email(['a'], { eventId: yearly.id, eventOccurrenceOn: day });
      expect((await s.schedule(now)).eventOccurrenceOn).toBe(day);
      expect(await s.reasonOf(s.draft({ eventId: yearly.id, eventOccurrenceOn: date(21) }))).toBe('eventOccurrenceOn: INVALID');
      expect(await s.reasonOf(s.draft({ eventOccurrenceOn: day }))).toBe('eventOccurrenceOn: INVALID');
      // The year belongs to the approved revision.
      await expect(prisma.marketingCampaign.update({ where: { id: now.id }, data: { eventOccurrenceOn: new Date(next) } })).rejects.toThrow('immutable');
    });
    test('a single event keeps its own date, and its time is bounded by it', async () => {
      const event = await s.event({ eventDate: new Date(date(3)) });
      const row = await s.email(['a'], { eventId: event.id });
      expect(await s.reasonOf(s.schedule(row, 5 * 1440))).toBe('runAt: OUTSIDE_EVENT');
      expect((await s.schedule(row, 1440)).eventOccurrenceOn).toBe(date(3));
    });
    test('an unverified date never reaches a schedule, a run or a reminder', async () => {
      const event = await s.event({ name: 'Diwali', category: 'FESTIVAL' });
      const row = await s.email(['a'], { eventId: event.id });
      const plan = await s.schedule(row);
      await prisma.marketingEvent.update({ where: { id: event.id }, data: { status: 'DRAFT' } });
      expect(await s.codeOf(s.run()(ctx => reschedule(ctx, plan.id, { generation: 1, runAt: s.inMinutes(90) })))).toBe('EVENT_UNVERIFIED');
      expect(await s.codeOf(s.run()(ctx => createReminder(ctx, { eventId: event.id, occurrenceOn: date(10), kind: 'PREPARE_CONTENT', daysBefore: 3 })))).toBe('EVENT_UNVERIFIED');
      await s.due(plan.id);
      expect(await work(plan.id)).toMatchObject({ status: 'FAILED', errorCode: 'EVENT_UNVERIFIED' });
      expect(await s.deliveries(row.id)).toEqual([]);
    });
    test('a discount stores the chosen year and refuses one outside its validity', async () => {
      const day = date(20);
      const yearly = await s.event({ fixedAnnual: true, eventDate: new Date(day) });
      const next = String(Number(day.slice(0, 4)) + 1) + day.slice(4);
      const offer = { name: 'Yearly', discountType: 'PERCENTAGE', discountValue: '5', startsAt: date(1) + 'T00:00:00Z', expiresAt: date(40) + 'T00:00:00Z', eventId: yearly.id };
      const made = await s.run()(ctx => createDiscount(ctx, { ...offer, eventOccurrenceOn: day }));
      expect(made.eventOccurrenceOn).toBe(day);
      expect(await s.codeOf(s.run()(ctx => createDiscount(ctx, { ...offer, eventOccurrenceOn: next })))).toBe('INVALID_TRANSITION');
      const old = await s.run()(ctx => createDiscount(ctx, offer));
      expect((await s.run()(ctx => getDiscount(ctx, old.id))).eventOccurrenceOn).toBeNull();
      const edited = await s.run()(ctx => editDiscount(ctx, old.id, { ...s.v(old), offer: { ...offer, eventOccurrenceOn: day } }, false));
      expect(edited.eventOccurrenceOn).toBe(day);
      expect(await prisma.marketingAuditLog.count({ where: { entityId: old.id, action: 'DISCOUNT_EVENT_CHANGED' } })).toBe(2);
    });
    test('a copy does not carry a date that is over', async () => {
      const event = await s.event({ eventDate: new Date(date(-5)) });
      const row = await s.draft({ eventId: event.id, eventOccurrenceOn: date(-5) });
      expect((await s.run()(ctx => duplicateEmail(ctx, row.id, { name: 'Copy' }))).eventOccurrenceOn).toBeNull();
    });
  });

  describe('running', () => {
    test('executes an email campaign once and keeps simulations apart from real results', async () => {
      const row = await s.email(['a', 'b', 'c']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const { email, use } = mail();
      expect(await work(plan.id, use)).toMatchObject({ status: 'COMPLETED', errorCode: null, attemptCount: 1,
        attempts: [{ number: 1, outcome: 'COMPLETED', passed: 3, failed: 0, excluded: 0, uncertain: 0, waiting: 0 }] });
      expect(email.sent).toHaveLength(3);
      expect(await jobsOf(plan.id)).toEqual([]);
      const { deliveries } = await s.run()(ctx => getEmail(ctx, row.id));
      expect(deliveries.dryRun.passed).toBe(3);
      expect(Object.values(deliveries.live).every(n => n === 0)).toBe(true);
      expect((await prisma.marketingAuditLog.findMany({ where: { entityId: plan.id }, orderBy: { createdAt: 'asc' } })).map(a => a.action)).toEqual(['SCHEDULE_CREATED','SCHEDULE_STARTED','SCHEDULE_COMPLETED']);
      await expect(prisma.marketingSchedule.update({ where: { id: plan.id }, data: { status: 'PENDING', completedAt: null } })).rejects.toThrow('reopened');
    });
    test.each(['FACEBOOK','INSTAGRAM'] as const)('executes a %s post once', async platform => {
      const row = await s.post(platform, page[platform]);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const { social, use } = post('SUCCESS');
      expect(await work(plan.id, use)).toMatchObject({ channel: platform, status: 'COMPLETED', attempts: [{ passed: 1 }] });
      expect(social.calls.map(c => c.step)).toEqual(platform === 'FACEBOOK' ? ['FACEBOOK'] : ['CONTAINER','STATUS','PUBLISH']);
      expect((await s.deliveries(row.id)).map(d => [d.mode, d.providerId])).toEqual([['DRY_RUN', null]]);
    });
    test('continues an Instagram picture that is still being processed, without a second container', async () => {
      const row = await s.post('INSTAGRAM', page.INSTAGRAM);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const first = post('PROCESSING');
      expect(await work(plan.id, first.use)).toMatchObject({ status: 'PENDING', attempts: [{ outcome: 'RETRY', waiting: 1 }] });
      const [{ containerId }] = await s.deliveries(row.id);
      expect(containerId).toMatch(/^mock_/);
      await s.due(plan.id);
      const second = post('SUCCESS');
      expect(await work(plan.id, second.use)).toMatchObject({ status: 'COMPLETED', attemptCount: 2 });
      expect(second.social.calls.map(c => c.step)).toEqual(['STATUS','PUBLISH']);
      expect((await s.deliveries(row.id))[0].containerId).toBe(containerId);
    });
    test('several schedulers and several workers execute a schedule once', async () => {
      const row = await s.email(['a', 'b']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const queues = [s.memory(), s.memory(), s.memory()];
      await Promise.all(queues.map(q => dispatch(q)));
      const jobs = queues.flatMap(q => q.jobs).filter(j => j.scheduleId === plan.id);
      expect(jobs.length).toBeGreaterThan(0);
      const { email, use } = mail();
      await Promise.all([...jobs, ...jobs, jobs[0], jobs[0]].map(job => perform(job, use)));
      expect(email.sent).toHaveLength(2);
      expect(await s.read(plan.id)).toMatchObject({ status: 'COMPLETED', attemptCount: 1 });
      await expect(prisma.marketingScheduleAttempt.createMany({ data: [2, 3].map(number => ({ scopeId: s.scopeId, scheduleId: plan.id, number, generation: 1 })) })).rejects.toThrow();
    });
    test('checks consent, suppression and ownership again for every person', async () => {
      const row = await s.email(['a', 'b', 'c', 'd']);
      const people = await prisma.marketingRecipient.findMany({ where: { campaignId: row.id }, orderBy: { email: 'asc' } });
      const plan = await s.schedule(row);
      const change = (i: number, data: object) => prisma.marketingConsent.updateMany({ where: { scopeId: s.scopeId, email: people[i].email }, data });
      await change(0, { status: 'UNSUBSCRIBED', withdrawnAt: new Date() });
      await change(1, { status: 'SUPPRESSED', suppressionReason: 'BOUNCE' });
      await prisma.rawLead.update({ where: { id: people[2].rawLeadId! }, data: { dealerId: s.foreignId } });
      // Someone who agrees after scheduling is not added.
      await s.lead(row.audience!.name, s.mail('late')); await s.consent(s.mail('late'));
      await s.due(plan.id);
      const { email, use } = mail();
      expect(await work(plan.id, use)).toMatchObject({ status: 'COMPLETED', attempts: [{ passed: 1, excluded: 3 }] });
      expect(email.sent.map(m => m.to)).toEqual([people[3].email]);
      await prisma.rawLead.update({ where: { id: people[2].rawLeadId! }, data: { dealerId: s.dealerId } });
    });
    test('a provider-wide suppression excludes the person', async () => {
      const row = await s.email(['a', 'b']);
      const [person] = await prisma.marketingRecipient.findMany({ where: { campaignId: row.id }, orderBy: { email: 'asc' } });
      const other = await s.email(['x']);
      const d = await prisma.marketingDelivery.create({ data: { scopeId: s.scopeId, channel: 'EMAIL', campaignId: other.id, contentId: other.content.id, executionKey: randomUUID(),
        recipientId: (await prisma.marketingRecipient.findFirstOrThrow({ where: { campaignId: other.id } })).id } });
      const account = { provider: 'SENDGRID', accountKey: s.account };
      const source = await prisma.marketingProviderEvent.create({ data: { ...account, eventKey: 'a'.repeat(32) + randomUUID().replace(/-/g, ''), scopeId: s.scopeId, deliveryId: d.id, type: 'BOUNCED', occurredAt: new Date() } });
      await prisma.marketingProviderSuppression.create({ data: { ...account, email: person.email, reason: 'HARD_BOUNCE', sourceEventId: source.id, occurredAt: new Date() } });
      s.on({ MARKETING_SENDGRID_ACCOUNT_ID: s.account });
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const { email, use } = mail();
      expect(await work(plan.id, use)).toMatchObject({ status: 'COMPLETED', attempts: [{ passed: 1, excluded: 1 }] });
      expect(email.sent.map(m => m.to)).not.toContain(person.email);
    });
    test('stops at an approval, offer or recipient list that is not the scheduled one', async () => {
      const revoked = await s.email(['a']);
      const p1 = await s.schedule(revoked);
      await prisma.marketingApproval.updateMany({ where: { campaignId: revoked.id }, data: { status: 'CANCELLED' } });
      const offer = await s.offer(new Date(Date.now() - 86400000), new Date(Date.now() + 86400000));
      const expired = await s.email(['a'], { promotionId: offer.id });
      const p2 = await s.schedule(expired);
      await prisma.marketingApproval.deleteMany({ where: { promotionId: offer.id } });
      const at = new Date(Date.now() - 3 * 86400000);
      await prisma.marketingPromotion.update({ where: { id: offer.id }, data: { startsAt: at, expiresAt: new Date(Date.now() - 1000) } });
      await prisma.marketingApproval.create({ data: { scopeId: s.scopeId, promotionId: offer.id, revision: 1, submittedBy: s.admin.id, reviewerId: s.reviewer.id, status: 'APPROVED', submittedAt: at, reviewedAt: at } });
      const grown = await s.email(['a']);
      const p3 = await s.schedule(grown);
      await prisma.marketingRecipient.create({ data: { scopeId: s.scopeId, campaignId: grown.id, email: s.mail('extra') } });
      const { email, use } = mail();
      for (const [plan, code] of [[p1, 'APPROVAL_REQUIRED'], [p2, 'PROMOTION_EXPIRED'], [p3, 'RECIPIENTS_CHANGED']] as const) {
        await s.due(plan.id);
        expect(await work(plan.id, use)).toMatchObject({ status: 'FAILED', errorCode: code, attemptCount: 1 });
      }
      expect(email.sent).toEqual([]);
    });
    test('stops when the person who scheduled it lost access', async () => {
      const row = await s.email(['a'], {}, s.foreign, s.foreignReviewer);
      const plan = await s.schedule(row, 60, s.foreign);
      await prisma.user.update({ where: { id: s.foreign.id }, data: { role: 'DEALER_STAFF' } });
      await s.due(plan.id);
      const [job] = await jobsOf(plan.id);
      await perform(job);
      expect(await s.stored(plan.id)).toMatchObject({ status: 'FAILED', errorCode: 'PERMISSION_DENIED' });
      await prisma.user.update({ where: { id: s.foreign.id }, data: { role: 'DEALER_ADMIN' } });
    });
    test('never starts something that is much too late', async () => {
      const row = await s.email(['a']);
      const plan = await s.schedule(row);
      await s.due(plan.id, 7 * 3600);
      expect(await jobsOf(plan.id)).toEqual([]);
      expect(await s.read(plan.id)).toMatchObject({ status: 'FAILED', errorCode: 'MISSED' });
      // Nothing was executed, so a new time can be chosen.
      expect((await s.schedule(row)).status).toBe('PENDING');
    });
    test('refuses a stored live schedule', async () => {
      const row = await s.email(['a']);
      const plan = await s.schedule(row);
      const { id: _id, ...copy } = await s.stored(plan.id);
      await s.run()(ctx => cancelSchedule(ctx, plan.id, { generation: 1, reason: 'x' }));
      const live = await prisma.marketingSchedule.create({ data: { ...copy, mode: 'LIVE' } });
      await s.due(live.id);
      const { email, use } = mail();
      expect(await work(live.id, use)).toMatchObject({ simulated: false, status: 'FAILED', errorCode: 'LIVE_DISABLED' });
      expect(email.sent).toEqual([]);
      expect(await s.deliveries(row.id)).toEqual([]);
    });
  });

  describe('failures', () => {
    test('repeats only what the provider certainly did not take, with growing pauses', async () => {
      const row = await s.email(['a', 'b']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      let limited = '';
      const first = mail(m => !limited || limited === m.to ? (limited = m.to, { outcome: 'REJECTED', code: 'RATE_LIMITED' }) : { outcome: 'ACCEPTED', messageId: null });
      const after = await work(plan.id, first.use);
      expect(after).toMatchObject({ status: 'PENDING', attempts: [{ outcome: 'RETRY', passed: 1, waiting: 1 }] });
      expect(after.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 20000);
      expect(await jobsOf(plan.id)).toEqual([]);
      await s.due(plan.id);
      const second = mail();
      expect(await work(plan.id, second.use)).toMatchObject({ status: 'COMPLETED', attemptCount: 2, attempts: [{ passed: 2 }, {}] });
      expect(second.email.sent.map(m => m.to)).toEqual([limited]);
    });
    test('gives up after a bounded number of attempts', async () => {
      const row = await s.post('FACEBOOK', page.FACEBOOK);
      const plan = await s.schedule(row);
      const pauses: number[] = [];
      const { social, use } = post('RATE_LIMITED');
      let state = await s.read(plan.id);
      for (let i = 0; i < 10 && ['PENDING'].includes(state.status); i++) {
        await s.due(plan.id);
        state = await work(plan.id, use);
        if (state.nextAttemptAt) pauses.push(Math.round((state.nextAttemptAt.getTime() - Date.now()) / 1000));
      }
      expect(state).toMatchObject({ status: 'FAILED', errorCode: 'DELIVERY_FAILED', attemptCount: 8 });
      expect(state.attempts.filter(a => a.errorCode)).toHaveLength(1);
      expect(social.calls).toHaveLength(8);
      expect(pauses.every((p, i) => !i || p >= pauses[i - 1])).toBe(true);
    });
    test('does not repeat a refusal', async () => {
      const row = await s.post('FACEBOOK', page.FACEBOOK);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      expect(await work(plan.id, post('INVALID_AUTHORIZATION').use)).toMatchObject({ status: 'FAILED', errorCode: 'DELIVERY_FAILED', attemptCount: 1 });
      expect(await s.codeOf(s.schedule(row))).toBe('ALREADY_EXECUTED');
    });
    test('an unclear answer stays open and is never repeated until a person closes it', async () => {
      const row = await s.post('FACEBOOK', page.FACEBOOK);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      expect(await work(plan.id, post('UNCERTAIN').use)).toMatchObject({ status: 'UNCERTAIN', completedAt: null, attempts: [{ uncertain: 1 }] });
      expect(await jobsOf(plan.id)).toEqual([]);
      expect(await s.codeOf(s.schedule(row))).toBe('ALREADY_EXECUTED');
      for (const act of [pauseSchedule, resumeSchedule]) expect(await s.codeOf(s.run()(ctx => act(ctx, plan.id, { generation: 1 })))).toBe('INVALID_TRANSITION');
      expect(await s.codeOf(s.run()(ctx => cancelSchedule(ctx, plan.id, { generation: 1, reason: 'x' })))).toBe('INVALID_TRANSITION');
      const asked = post('SUCCESS').social;
      expect((await reconcileSchedule(s.run(), plan.id, { generation: 1 }, asked)).status).toBe('UNCERTAIN');
      expect(await reconcileSchedule(s.run(), plan.id, { generation: 1, reason: 'Checked on the Page' }, asked)).toMatchObject({ status: 'FAILED', errorCode: 'CLOSED_UNCERTAIN' });
      expect(asked.calls).toEqual([]);
      expect(await jobsOf(plan.id)).toEqual([]);
    });
    test('an unclear email is not sent again while the others are finished', async () => {
      const row = await s.email(['a', 'b']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      let n = 0;
      const { email, use } = mail(() => { if (!n++) throw new Error('timeout'); return { outcome: 'ACCEPTED', messageId: null }; });
      expect(await work(plan.id, use)).toMatchObject({ status: 'UNCERTAIN', attempts: [{ passed: 1, uncertain: 1 }] });
      expect(email.sent).toHaveLength(2);
    });
    test('continues after a worker that disappeared, without repeating finished deliveries', async () => {
      const row = await s.email(['a', 'b', 'c']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const [job] = await jobsOf(plan.id);
      // The first worker freezes after one message and never comes back.
      let free = () => {};
      const blocked = new Promise<void>(resolve => { free = resolve; });
      let sent = 0;
      const first = mail(async () => { if (sent++) { await blocked; } return { outcome: 'ACCEPTED', messageId: null }; });
      const lost = perform(job, first.use);
      while (sent < 2) await new Promise(r => setTimeout(r, 20));
      await prisma.marketingSchedule.update({ where: { id: plan.id }, data: { leaseUntil: new Date(Date.now() - 1) } });
      expect(await jobsOf(plan.id)).toEqual([]);
      expect(await s.read(plan.id)).toMatchObject({ status: 'PENDING', errorCode: 'ABANDONED', attempts: [{ outcome: 'ABANDONED' }] });
      free(); await lost;
      expect(await s.read(plan.id)).toMatchObject({ status: 'PENDING' });
      await s.due(plan.id);
      const second = mail();
      expect(await work(plan.id, second.use)).toMatchObject({ status: 'COMPLETED', attempts: [{ passed: 3 }, {}] });
      const rows = await s.deliveries(row.id);
      expect(rows.map(d => d.attemptCount)).toEqual([1, 1, 1]);
      expect(leaseTime).toBeGreaterThan(0);
    });
    test('a publishing step that was interrupted counts as unclear, never as open', async () => {
      const row = await s.post('FACEBOOK', page.FACEBOOK);
      const plan = await s.schedule(row);
      const id = await s.run()(ctx => startPublication(ctx, row.id, s.v(row), 'DRY_RUN'));
      const at = new Date(Date.now() - 600000);
      await prisma.marketingDelivery.update({ where: { id }, data: { status: 'PROCESSING', attemptCount: 1, lastAttemptAt: at, publishStartedAt: at } });
      await s.due(plan.id);
      const { social, use } = post('SUCCESS');
      expect(await work(plan.id, use)).toMatchObject({ status: 'UNCERTAIN' });
      expect(social.calls).toEqual([]);
    });
    test('keeps the schedule while the queue is away and hands it over afterwards', async () => {
      const row = await s.email(['a']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      queue.up = false;
      expect(await jobsOf(plan.id)).toEqual([]);
      expect((await s.stored(plan.id)).status).toBe('PENDING');
      queue.up = true;
      // The process dies between the database and the queue: the row is QUEUED and its job does not exist.
      const broken = { ready: async () => true, add: async () => { throw new Error('down'); } };
      await expect(dispatch(broken)).rejects.toThrow('down');
      expect((await s.stored(plan.id)).status).toBe('QUEUED');
      expect(await jobsOf(plan.id)).toHaveLength(1);
      expect((await work(plan.id)).status).toBe('COMPLETED');
    });
  });

  describe('control', () => {
    test('a paused schedule waits for a person, and old jobs do nothing', async () => {
      const row = await s.email(['a']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const [old] = await jobsOf(plan.id);
      const paused = await s.run()(ctx => pauseSchedule(ctx, plan.id, { generation: 1 }));
      expect(paused).toMatchObject({ status: 'PAUSED', generation: 2 });
      const { email, use } = mail();
      await perform(old, use);
      expect(await jobsOf(plan.id)).toEqual([]);
      expect(email.sent).toEqual([]);
      expect(await s.reasonOf(s.run()(ctx => resumeSchedule(ctx, plan.id, { generation: 2 })))).toBe('runAt: PAST');
      expect(await s.codeOf(s.run()(ctx => resumeSchedule(ctx, plan.id, { generation: 1 })))).toBe('STALE_REVISION');
      expect(await s.run()(ctx => reschedule(ctx, plan.id, { generation: 2, runAt: s.inMinutes(30) }))).toMatchObject({ status: 'PAUSED', generation: 3 });
      expect(await s.run()(ctx => resumeSchedule(ctx, plan.id, { generation: 3 }))).toMatchObject({ status: 'PENDING', generation: 4 });
    });
    test('a cancelled schedule never runs and keeps its history', async () => {
      const row = await s.email(['a']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const [old] = await jobsOf(plan.id);
      expect(await s.run()(ctx => cancelSchedule(ctx, plan.id, { generation: 1, reason: 'Wrong day' }))).toMatchObject({ status: 'CANCELLED', cancellationReason: 'Wrong day' });
      await perform(old);
      expect(await s.deliveries(row.id)).toEqual([]);
      expect(await prisma.marketingApproval.count({ where: { campaignId: row.id, status: 'APPROVED' } })).toBe(1);
      expect((await s.schedule(row)).status).toBe('PENDING');
      const { items } = await s.run()(ctx => listSchedules(ctx, { scopeId: s.scopeId, page: 1, view: 'history' }));
      expect(items.some(i => i.id === plan.id)).toBe(true);
    });
    test('cancelling the campaign ends its schedule', async () => {
      const row = await s.email(['a']);
      const plan = await s.schedule(row);
      await s.run()(ctx => cancelEmail(ctx, row.id, { ...s.v(row), reason: 'Not needed' }));
      expect(await s.read(plan.id)).toMatchObject({ status: 'CANCELLED', cancellationReason: 'Not needed' });
    });
    test('a pause during the run stops before the next person', async () => {
      const row = await s.email(['a', 'b', 'c']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const { email, use } = mail(async () => { if (email.sent.length === 1) await s.run()(ctx => pauseSchedule(ctx, plan.id, { generation: 1 })); return { outcome: 'ACCEPTED', messageId: null }; });
      expect(await work(plan.id, use)).toMatchObject({ status: 'PAUSED', attempts: [{ outcome: 'INTERRUPTED' }] });
      expect(email.sent).toHaveLength(1);
      await s.run()(ctx => resumeSchedule(ctx, plan.id, { generation: 2 }));
      const rest = mail();
      expect(await work(plan.id, rest.use)).toMatchObject({ status: 'COMPLETED', attempts: [{ passed: 3 }, {}] });
      expect(rest.email.sent).toHaveLength(2);
    });
    test('the emergency stop blocks new work, running work and the provider call itself', async () => {
      const [waiting, active] = [await s.email(['a']), await s.email(['a', 'b'])];
      const [p1, p2] = [await s.schedule(waiting), await s.schedule(active)];
      await s.due(p2.id);
      const { email, use } = mail(async () => { await s.run()(ctx => stopAutomation(ctx, { reason: 'Wrong text' })); return { outcome: 'ACCEPTED', messageId: null }; });
      expect(await work(p2.id, use)).toMatchObject({ status: 'PENDING', attempts: [{ outcome: 'INTERRUPTED' }] });
      expect(email.sent).toHaveLength(1);
      await s.due(p1.id);
      expect(await jobsOf(p1.id)).toEqual([]);
      expect(await jobsOf(p2.id)).toEqual([]);
      // A job that was already in the queue is put back.
      await prisma.marketingSchedule.update({ where: { id: p1.id }, data: { status: 'QUEUED', queuedAt: new Date() } });
      await perform({ scheduleId: p1.id, generation: 1, attempt: 0 }, use);
      expect(await s.stored(p1.id)).toMatchObject({ status: 'PENDING', attemptCount: 0 });
      expect((await s.api('get', 'schedules/status').expect(200)).body.data.control).toMatchObject({ stopped: true, reason: 'Wrong text', stoppedByName: 'Test' });
      // Another company or dealer is not affected.
      expect(await stopOf(prisma, s.foreignScope)).toBeNull();
      expect(await s.codeOf(s.run()(ctx => stopAutomation(ctx, { reason: 'again' })))).toBe('INVALID_TRANSITION');
      expect((await s.run()(ctx => resumeAutomation(ctx, {}))).stopped).toBe(false);
      expect((await work(p1.id)).status).toBe('COMPLETED');
      expect((await work(p2.id)).status).toBe('COMPLETED');
      expect(await prisma.marketingAuditLog.count({ where: { scopeId: s.scopeId, entityType: 'MarketingAutomationControl', entityId: s.scopeId } })).toBe(2);
    });
    test('a stop between the claim and the provider prevents the call and loses nobody', async () => {
      const row = await s.post('FACEBOOK', page.FACEBOOK);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const { social, use } = post('SUCCESS');
      // The post is already taken when the stop arrives: the last check before the provider is the only one left.
      let late: (() => Promise<unknown>) | null = () => s.run()(ctx => stopAutomation(ctx, { reason: 'Late stop' }));
      prisma.$use(async (params, next) => {
        if (late && params.model === 'MarketingSchedule' && params.action === 'count' && !params.runInTransaction) { const act = late; late = null; await act(); }
        return next(params);
      });
      const state = await work(plan.id, use);
      expect(late).toBeNull();
      expect(social.calls).toEqual([]);
      expect(state).toMatchObject({ status: 'PENDING', attempts: [{ outcome: 'RETRY', waiting: 1 }] });
      await s.due(plan.id);
      expect(await jobsOf(plan.id)).toEqual([]);
      await s.run()(ctx => resumeAutomation(ctx, {}));
      expect((await work(plan.id)).status).toBe('COMPLETED');
    });
    test('switches that are turned off after scheduling hold the work back', async () => {
      const row = await s.email(['a']);
      const plan = await s.schedule(row);
      await s.due(plan.id);
      const [job] = await jobsOf(plan.id);
      for (const off of <Record<string, string>[]>[{ MARKETING_EMAIL_ENABLED: 'false' }, { MARKETING_SCHEDULER_ENABLED: 'false' }, { MARKETING_DRY_RUN: 'false' }, { MARKETING_ENABLED: 'false' }]) {
        s.on(off);
        expect(await jobsOf(plan.id).then(j => j.length)).toBeLessThanOrEqual(1);
        await prisma.marketingSchedule.update({ where: { id: plan.id }, data: { status: 'QUEUED', queuedAt: new Date() } });
        await perform(job);
        expect(await s.stored(plan.id)).toMatchObject({ status: 'PENDING', attemptCount: 0 });
        expect(await jobsOf(plan.id)).toEqual([]);
      }
      s.on();
      expect((await work(plan.id)).status).toBe('COMPLETED');
    });
    test('reports a missing queue honestly', async () => {
      expect(await automationHealth()).toEqual({ enabled: true, queueConfigured: false, queue: 'UNAVAILABLE', scheduler: 'NOT_RUNNING', lastRun: null });
      s.settings();
      expect((await s.api('get', 'schedules/status').expect(200)).body.data).toMatchObject({ enabled: false, queue: 'DISABLED', scheduler: 'DISABLED', dryRun: true, liveAvailable: false });
      s.on({ MARKETING_ENABLED: 'false' });
      await s.api('get', 'schedules/status').expect(503);
    });
    test('offers only campaigns that can be scheduled', async () => {
      const row = await s.email(['a']);
      const ids = async () => (await s.run()(ctx => listCandidates(ctx, { scopeId: s.scopeId, page: 1 }))).items.map(i => i.id);
      expect(await ids()).toContain(row.id);
      const plan = await s.schedule(row);
      expect(await ids()).not.toContain(row.id);
      await s.due(plan.id); await work(plan.id);
      expect(await ids()).not.toContain(row.id);
    });
    test('the audit list includes scheduling only on request', async () => {
      const read = async (query: object) => (await s.api('get', 'audit-logs').query({ limit: '100', ...query }).expect(200)).body.data.items as { action: string }[];
      expect((await read({ includeSchedules: 'true' })).some(a => a.action === 'SCHEDULE_CREATED')).toBe(true);
      expect((await read({})).some(a => a.action.startsWith('SCHEDULE_'))).toBe(false);
    });
  });

  describe('reminders', () => {
    const day = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    const make = (eventId: string, more: object = {}) => s.run()(ctx => createReminder(ctx, { eventId, occurrenceOn: day(10), kind: 'PREPARE_CONTENT', daysBefore: 7, ...more }));
    test('notifies the person once and starts, approves or changes nothing', async () => {
      const event = await s.event();
      const row = await s.email(['a'], { eventId: event.id });
      const reminder = await make(event.id);
      expect(reminder.dueAt.toISOString()).toBe(day(3) + 'T03:30:00.000Z');
      expect(await s.codeOf(make(event.id))).toBe('DUPLICATE');
      expect(await s.reasonOf(make(event.id, { daysBefore: 20 }))).toBe('daysBefore: PAST');
      expect(await s.reasonOf(make(event.id, { occurrenceOn: day(11) }))).toBe('occurrenceOn: INVALID');
      await prisma.marketingReminder.update({ where: { id: reminder.id }, data: { dueAt: new Date(Date.now() - 1000) } });
      const before = await prisma.marketingCampaign.findUnique({ where: { id: row.id } });
      // A reminder does not need the queue.
      await Promise.all([dispatch(null), dispatch(null), dispatch(null)]);
      const notes = await prisma.notification.findMany({ where: { userId: s.admin.id, entityId: event.id } });
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ type: 'MARKETING_REMINDER', title: 'Marketing reminder: Company day' });
      expect(await prisma.marketingCampaign.findUnique({ where: { id: row.id } })).toEqual(before);
      expect(await prisma.marketingSchedule.count({ where: { campaignId: row.id } })).toBe(0);
    });
    test('skips a reminder when its dealer no longer has Marketing access', async () => {
      const event = await s.event();
      const reminder = await make(event.id);
      await prisma.marketingReminder.update({ where: { id: reminder.id }, data: { dueAt: new Date(Date.now() - 1000) } });
      s.on({ MARKETING_DEALER_IDS: s.foreign.dealerId! });
      await dispatch(null);
      expect((await prisma.marketingReminder.findUniqueOrThrow({ where: { id: reminder.id } })).status).toBe('SKIPPED');
      expect(await prisma.notification.count({ where: { entityId: event.id } })).toBe(0);
    });
    test('skips an event whose date is not verified any more, and can be cancelled by its owner only', async () => {
      const event = await s.event();
      const reminder = await make(event.id, { kind: 'REVIEW_DISCOUNTS', daysBefore: 3 });
      const other = await make(event.id, { kind: 'REVIEW_CAMPAIGNS', daysBefore: 1 });
      expect(await s.codeOf(s.run(s.reviewer)(ctx => cancelReminder(ctx, other.id, {})))).toBe('NOT_FOUND');
      expect((await s.run()(ctx => cancelReminder(ctx, other.id, {}))).status).toBe('CANCELLED');
      await prisma.marketingEvent.update({ where: { id: event.id }, data: { status: 'DRAFT' } });
      await prisma.marketingReminder.updateMany({ where: { eventId: event.id, status: 'PENDING' }, data: { dueAt: new Date(Date.now() - 1000) } });
      await dispatch(null);
      expect((await prisma.marketingReminder.findUniqueOrThrow({ where: { id: reminder.id } })).status).toBe('SKIPPED');
      expect(await prisma.notification.count({ where: { entityId: event.id } })).toBe(0);
    });
  });

  test('a schedule cannot point to another scope', async () => {
    const row = await s.email(['a']);
    const plan = await s.schedule(row);
    const { id: _id, ...copy } = await s.stored(plan.id);
    await s.run()(ctx => cancelSchedule(ctx, plan.id, { generation: 1, reason: 'x' }));
    await expect(prisma.marketingSchedule.create({ data: { ...copy, scopeId: s.foreignScope } })).rejects.toThrow();
    expect(await s.codeOf(s.run()(ctx => createSchedule(ctx, { campaignId: randomUUID(), revision: 1, updatedAt: new Date().toISOString(), runAt: s.inMinutes(9) })))).toBe('NOT_FOUND');
  });
});

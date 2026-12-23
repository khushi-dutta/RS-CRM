import { randomBytes, randomUUID } from 'crypto';
import request from 'supertest';
import { app } from '../../index';
import { prisma } from '../../lib/clients';
import { generateAccessToken } from '../../utils/jwt';
import { authorized } from '../services/access';
import { decide } from '../services/approvals';
import { localTime } from '../services/business-time';
import type { Run } from '../services/emails';
import type { ScheduleJob } from '../services/schedule-queue';
import { createSchedule, getSchedule } from '../services/schedules';
import { connectAccounts, finishSignIn, startConnection } from '../services/social-accounts';
import { createPost, getPost, submitPost } from '../services/social-posts';
import { emailFixture } from './email-fixture';

export const zone = 'Asia/Kolkata';
// Synthetic campaigns, posts and schedules shared by the scheduling test files. Not a test file itself.
export function scheduleFixture() {
  const f = emailFixture();
  const keys = 'test:' + randomBytes(32).toString('base64');
  const on = (extra: Record<string, string> = {}) => f.settings({ MARKETING_SOCIAL_ENABLED: 'true', MARKETING_SCHEDULER_ENABLED: 'true', MARKETING_SOCIAL_ENCRYPTION_KEYS: keys, ...extra });
  const run = (user = f.admin): Run => work => authorized(user, 'MARKETING_MANAGE', work);
  let caller = 0;
  const api = (method: 'get'|'post'|'patch', path: string, user = f.admin) => request(app)[method]('/api/marketing/' + path).set('X-Forwarded-For', '10.10.' + (caller >> 8) + '.' + (caller++ & 255))
    .set('Authorization', 'Bearer ' + generateAccessToken(user)).query({ scopeId: 'dealer:' + user.dealerId });
  const inMinutes = (minutes: number) => localTime(new Date(Date.now() + minutes * 60000), zone);
  const email = async (names: string[], more: object = {}, user = f.admin, by = f.reviewer) => {
    const city = 'City ' + randomUUID().slice(0, 8);
    return f.approved({ audienceId: await f.group(city, names.map(n => n + randomUUID().slice(0, 6)), user), ...more }, user, by);
  };
  const accounts = async (user = f.admin) => {
    const state = new URL((await run(user)(ctx => startConnection(ctx, {}))).authorizationUrl, 'https://x.invalid').searchParams;
    const attempt = await finishSignIn(run(user), { state: state.get('state'), code: state.get('code') });
    const { items } = await run(user)(ctx => connectAccounts(ctx, { attemptId: attempt.attemptId,
      accounts: attempt.accounts.filter(a => !a.missing.length).map(({ platform, providerAccountId }) => ({ platform, providerAccountId })) }));
    return Object.fromEntries(items.map(i => [i.platform, i.id])) as Record<'FACEBOOK'|'INSTAGRAM', string>;
  };
  const post = async (platform: 'FACEBOOK'|'INSTAGRAM', accountId: string, more: object = {}, user = f.admin, by = f.reviewer) => {
    const mediaId = platform === 'INSTAGRAM' ? (await prisma.marketingMedia.create({ data: { scopeId: 'dealer:' + user.dealerId, createdBy: user.id, objectKey: 'marketing-media/' + randomUUID() + '.jpg',
      originalFilename: 'x.jpg', mimeType: 'image/jpeg', sizeBytes: 1000, width: 1080, height: 1080, altText: 'Panels' } })).id : null;
    const draft = await run(user)(ctx => createPost(ctx, { name: 'Post ' + randomUUID().slice(0, 8), platform, accountId, mediaId, language: 'en', caption: 'Solar for your roof', ...more }));
    const sent = await run(user)(ctx => submitPost(ctx, draft.id, f.v(draft)));
    await run(by)(ctx => decide(ctx, sent.approvals.campaign!.id, { revision: sent.revision, action: 'approve' }));
    await run(by)(ctx => decide(ctx, sent.approvals.content!.id, { revision: sent.content.revision, action: 'approve' }));
    return run(user)(ctx => getPost(ctx, draft.id));
  };
  const event = (more: { eventDate?: Date } & Record<string, unknown> = {}, user = f.admin) => {
    const eventDate = more.eventDate ?? new Date(new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10));
    return prisma.marketingEvent.create({ data: { scopeId: 'dealer:' + user.dealerId, createdBy: user.id, name: 'Company day', category: 'COMPANY', status: 'VERIFIED', dateSource: 'Test', ...more,
      eventDate, year: eventDate.getUTCFullYear() } });
  };
  const offer = async (startsAt: Date, expiresAt: Date) => {
    const row = await prisma.marketingPromotion.create({ data: { scopeId: f.scopeId, createdBy: f.admin.id, name: 'Offer', discountType: 'PERCENTAGE', discountValue: 5, startsAt, expiresAt, status: 'APPROVED' } });
    const at = new Date(Date.now() - 1000);
    await prisma.marketingApproval.create({ data: { scopeId: f.scopeId, promotionId: row.id, revision: 1, submittedBy: f.admin.id, reviewerId: f.reviewer.id, status: 'APPROVED', submittedAt: at, reviewedAt: at } });
    return row;
  };
  type Target = { id: string; revision: number; updatedAt: Date };
  const schedule = (row: Target, minutes = 60, user = f.admin) => run(user)(ctx => createSchedule(ctx, { campaignId: row.id, ...f.v(row), runAt: inMinutes(minutes), timezone: zone }));
  const read = (id: string, user = f.admin) => run(user)(ctx => getSchedule(ctx, id));
  const stored = (id: string) => prisma.marketingSchedule.findUniqueOrThrow({ where: { id } });
  // Moves the start into the past instead of waiting for it.
  const due = (id: string, secondsAgo = 1) => prisma.marketingSchedule.update({ where: { id }, data: { runAt: new Date(Date.now() - secondsAgo * 1000), nextAttemptAt: null } });
  const deliveries = (campaignId: string) => prisma.marketingDelivery.findMany({ where: { campaignId }, orderBy: { id: 'asc' } });
  // Keeps the jobs in memory, for tests of the rules in PostgreSQL. The real queue has its own test file.
  const memory = () => { const jobs: ScheduleJob[] = []; return { up: true, jobs, async ready() { return this.up; }, async add(job: ScheduleJob) { jobs.push(job); } }; };
  const codeOf = (work: Promise<unknown>) => work.then(() => 'none', e => e.code as string);
  const reasonOf = (work: Promise<unknown>) => work.then(() => 'none', e => e.message as string);
  const stop = async () => {
    const where = { scopeId: { in: [f.scopeId, f.foreignScope] } };
    await prisma.marketingScheduleAttempt.deleteMany({ where });
    await prisma.marketingSchedule.deleteMany({ where });
    await prisma.marketingReminder.deleteMany({ where });
    await prisma.marketingAutomationControl.deleteMany({ where });
    await prisma.notification.deleteMany({ where: { userId: { in: [f.admin.id, f.reviewer.id, f.foreign.id] } } });
    await prisma.marketingProviderSuppression.deleteMany({ where: { accountKey: f.account } });
    await prisma.marketingProviderEvent.deleteMany({ where });
    await prisma.marketingDelivery.deleteMany({ where });
    await prisma.marketingApproval.deleteMany({ where });
    await prisma.marketingContent.deleteMany({ where });
    await prisma.marketingSocialCredential.deleteMany({ where });
    await prisma.marketingSocialAccount.deleteMany({ where });
    await prisma.marketingMedia.deleteMany({ where });
    await prisma.marketingOAuthAttempt.deleteMany({ where });
    await f.stop();
  };
  return { ...f, on, run, api, inMinutes, email, accounts, post, event, offer, schedule, read, stored, due, deliveries, memory, codeOf, reasonOf, stop };
}

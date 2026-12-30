const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { prisma: db } = require('../../../backend/dist/lib/clients');
const { authorized } = require('../../../backend/dist/marketing/services/access');
const { decide } = require('../../../backend/dist/marketing/services/approvals');
const { dispatch, perform } = require('../../../backend/dist/marketing/services/automation');
const { createPost, getPost, submitPost } = require('../../../backend/dist/marketing/services/social-posts');
const { connectAccounts, finishSignIn, startConnection } = require('../../../backend/dist/marketing/services/social-accounts');
const { MockSocialProvider } = require('../../../backend/dist/marketing/services/social-provider');
const { MockEmailProvider } = require('../../../backend/dist/marketing/services/email-provider');
const { createSchedule } = require('../../../backend/dist/marketing/services/schedules');
const { createReminder } = require('../../../backend/dist/marketing/services/reminders');
const { localTime } = require('../../../backend/dist/marketing/services/business-time');

const tag = process.env.P11_BROWSER_TAG;
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPXsAAAAASUVORK5CYII=';
const prefix = 'Phase 11 synthetic ';
const emails = ['admin','reviewer','dealer_admin','salesperson'];
const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const stamp = row => ({ revision: row.revision, updatedAt: new Date(row.updatedAt).toISOString() });
const company = 'company';

async function identity(name, role, dealerId, password) {
  const email = name + '@example.invalid';
  const existing = await db.user.findUnique({ where: { email } });
  if (existing && (!existing.name.startsWith(prefix) || existing.role !== role || existing.dealerId !== dealerId)) throw Error('Fixture login belongs to another workspace');
  const user = existing ? await db.user.update({ where: { email }, data: { password } }) :
    await db.user.create({ data: { email, password, role, dealerId, name: prefix + name } });
  return { id: user.id, name: user.name, role: user.role, dealerId: user.dealerId, zoneId: user.zoneId };
}

async function seed() {
  const password = await bcrypt.hash(process.env.PHASE6_FIXTURE_PASSWORD, 10);
  const dealerId = process.env.MARKETING_DEALER_IDS;
  await db.dealer.upsert({ where: { id: dealerId }, update: {}, create: {
    id: dealerId, companyName: 'Phase 11 synthetic dealer', contactName: 'Synthetic dealer', email: 'dealer@example.invalid', phone: '0000000000', address: 'Synthetic',
  } });
  const owner = await identity('admin', 'ADMIN', null, password);
  const reviewer = await identity('reviewer', 'ADMIN', null, password);
  await identity('dealer_admin', 'DEALER_ADMIN', dealerId, password);
  await identity('salesperson', 'SALESPERSON', null, password);
  for (const [id, dealer] of [[company, null], ['dealer:' + dealerId, dealerId]]) {
    await db.marketingScope.upsert({ where: { id }, update: {}, create: { id, dealerId: dealer } });
  }
  const profile = JSON.stringify({ name: 'Phase 11 Solar', phone: '0000000000', logoDataUrl: 'data:image/png;base64,' + image, brandColor: '#05786e' });
  await db.systemSetting.upsert({ where: { key: 'COMPANY_PROFILE' }, update: {}, create: { key: 'COMPANY_PROFILE', value: profile } });
  const own = work => authorized(owner, 'MARKETING_MANAGE', work);
  const review = work => authorized(reviewer, 'MARKETING_MANAGE', work);
  const festival = await db.marketingEvent.create({ data: { name: 'Phase 11 festival ' + tag, scopeId: company, createdBy: owner.id,
    category: 'FESTIVAL', eventDate: new Date(day()), year: Number(day().slice(0, 4)), status: 'VERIFIED', fixedAnnual: true, dateSource: 'Synthetic' } });
  const preparation = await db.marketingEvent.create({ data: { name: 'Preparation ' + tag, scopeId: company, createdBy: owner.id,
    category: 'COMPANY', eventDate: new Date(day(10)), year: Number(day(10).slice(0, 4)), status: 'VERIFIED', dateSource: 'Synthetic' } });
  const promo = await db.marketingPromotion.create({ data: { scopeId: company, createdBy: owner.id, name: 'Approved offer ' + tag,
    discountType: 'PERCENTAGE', discountValue: 5, startsAt: new Date(Date.now() - 3 * 86400000), expiresAt: new Date(Date.now() + 8 * 86400000), status: 'APPROVED' } });
  const reviewedAt = new Date(Date.now() - 1000);
  await db.marketingApproval.create({ data: { scopeId: company, promotionId: promo.id, revision: promo.revision, submittedBy: owner.id,
    reviewerId: reviewer.id, status: 'APPROVED', submittedAt: reviewedAt, reviewedAt } });
  await db.marketingMedia.upsert({ where: { scopeId_objectKey: { scopeId: company, objectKey: 'marketing-media/phase11-fixture.png' } }, update: {},
    create: { scopeId: company, createdBy: owner.id, objectKey: 'marketing-media/phase11-fixture.png', originalFilename: 'Studio fixture.png',
      mimeType: 'image/png', sizeBytes: Buffer.from(image, 'base64').length, width: 1, height: 1, altText: 'Synthetic image' } });
  let account = await db.marketingSocialAccount.findFirst({ where: { scopeId: company, platform: 'FACEBOOK', isSynthetic: true, status: 'CONNECTED' } });
  if (!account) {
    const started = await own(ctx => startConnection(ctx, {}));
    const query = new URL(started.authorizationUrl, 'https://example.invalid').searchParams;
    const grant = await finishSignIn(own, { state: query.get('state'), code: query.get('code') });
    const accounts = grant.accounts.filter(item => !item.missing.length).map(({ platform, providerAccountId }) => ({ platform, providerAccountId }));
    const result = await own(ctx => connectAccounts(ctx, { attemptId: grant.attemptId, accounts }));
    account = result.items.find(item => item.platform === 'FACEBOOK');
  }
  for (const outcome of ['UNCERTAIN', 'UNSUPPORTED_MEDIA']) {
    const draft = await own(ctx => createPost(ctx, { name: 'Phase 11 ' + outcome + ' ' + tag, platform: 'FACEBOOK', language: 'en', accountId: account.id, caption: 'Synthetic solar content' }));
    const pending = await own(ctx => submitPost(ctx, draft.id, stamp(draft)));
    await review(ctx => decide(ctx, pending.approvals.campaign.id, { revision: pending.revision, action: 'approve' }));
    await review(ctx => decide(ctx, pending.approvals.content.id, { revision: pending.content.revision, action: 'approve' }));
    const campaign = await own(ctx => getPost(ctx, draft.id));
    const plan = await own(ctx => createSchedule(ctx, { campaignId: campaign.id, ...stamp(campaign), runAt: localTime(new Date(Date.now() + 600000), 'Asia/Kolkata'), timezone: 'Asia/Kolkata' }));
    await db.marketingSchedule.update({ where: { id: plan.id }, data: { runAt: new Date(Date.now() - 1000) } });
    const jobs = [];
    await dispatch({ ready: async () => true, add: async job => jobs.push(job) });
    const job = jobs.find(item => item.scheduleId === plan.id);
    if (!job) throw Error('Synthetic execution was not queued');
    await perform(job, { email: () => new MockEmailProvider(), social: () => new MockSocialProvider(outcome) });
  }
  const reminder = await own(ctx => createReminder(ctx, { eventId: preparation.id, occurrenceOn: day(10), daysBefore: 3, kind: 'PREPARE_CONTENT' }));
  await db.marketingReminder.update({ where: { id: reminder.id }, data: { dueAt: new Date(Date.now() - 1000) } });
  await dispatch(null);
  return festival.id;
}

async function retire() {
  const password = await bcrypt.hash(randomUUID(), 10);
  await db.user.updateMany({
    where: { email: { in: emails.map(name => name + '@example.invalid') }, name: { startsWith: prefix } }, data: { password },
  });
}

if (!/@127\.0\.0\.1:55439\/rs_crm_phase(?:11|12b?)_dashboard_test$/.test(process.env.DATABASE_URL || '') ||
    !tag || !process.env.PHASE6_FIXTURE_PASSWORD) throw Error('Use an isolated Phase 11 browser database and synthetic credentials');
(process.argv[2] === 'retire' ? retire() : seed())
  .then(() => console.log('Phase 11 synthetic browser fixture ready'))
  .catch(error => { console.error(error.name + ': ' + (error.code || error.message)); process.exitCode = 1; })
  .finally(() => db.$disconnect());

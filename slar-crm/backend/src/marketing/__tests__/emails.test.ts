import { randomUUID } from 'crypto';
import request from 'supertest';
import { prisma } from '../../lib/clients';
import { app } from '../../index';
import { liveBlockers } from '../config/email';
import { attemptDelivery, dryRunEmail, startExecution } from '../services/emails';
import { EmailMessage, EmailOutcome, MockEmailProvider, SendGridEmailProvider } from '../services/email-provider';
import { emailFixture } from './email-fixture';

const f = emailFixture();
const { api, v, mail } = f;
// Several full approval flows run in one test. The default of five seconds is too short on a busy machine.
jest.setTimeout(20000);
const network = jest.spyOn(require('@sendgrid/mail').MailService.prototype, 'send').mockRejectedValue(new Error('A test reached the real client'));
afterAll(() => { expect(network).not.toHaveBeenCalled(); });

describe('SendGrid adapter with a mock transport', () => {
  const message: EmailMessage = { deliveryId: randomUUID(), to: 'person@example.invalid', subject: 'S', html: '<p>H</p>', text: 'T',
    from: { email: 'sender@example.invalid', name: 'N' }, replyTo: 'reply@example.invalid', headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
  const send = (transport: jest.Mock) => new SendGridEmailProvider(transport as never).send(message);
  beforeEach(() => f.live());
  afterAll(() => f.settings());

  test('sends one recipient without tracking or personal metadata', async () => {
    const transport = jest.fn().mockResolvedValue([{ statusCode: 202, headers: { 'x-message-id': 'abc.123' } }, {}]);
    expect(await send(transport)).toEqual({ outcome: 'ACCEPTED', messageId: 'abc.123' });
    const data = transport.mock.calls[0][0];
    expect(data).toMatchObject({ to: message.to, from: message.from, replyTo: message.replyTo, headers: message.headers, customArgs: { delivery_id: message.deliveryId },
      trackingSettings: { clickTracking: { enable: false }, openTracking: { enable: false }, subscriptionTracking: { enable: false } } });
    expect(Object.keys(data.customArgs)).toEqual(['delivery_id']);
  });
  test.each([[400, 'REJECTED', 'PROVIDER_REFUSED'], [401, 'REJECTED', 'PROVIDER_DENIED'], [413, 'REJECTED', 'PROVIDER_REFUSED'], [429, 'REJECTED', 'RATE_LIMITED'],
    [408, 'UNCERTAIN', 'NO_RESPONSE'], [500, 'UNCERTAIN', 'PROVIDER_ERROR'], [503, 'UNCERTAIN', 'PROVIDER_ERROR'], ['ECONNRESET', 'UNCERTAIN', 'NO_RESPONSE'], ['ETIMEDOUT', 'UNCERTAIN', 'NO_RESPONSE']])(
    'classifies %s without keeping provider text', async (code, outcome, reason) => {
      const result = await send(jest.fn().mockRejectedValue(Object.assign(new Error('secret person@example.invalid'), { code, response: { body: 'secret' } })));
      expect(result).toEqual({ outcome, code: reason });
    });
  test('an unexpected success status is uncertain', async () => {
    expect(await send(jest.fn().mockResolvedValue([{ statusCode: 200, headers: {} }, {}]))).toEqual({ outcome: 'UNCERTAIN', code: 'UNEXPECTED_STATUS' });
  });
  test.each([['MARKETING_ENABLED','false','MARKETING_DISABLED'], ['MARKETING_EMAIL_ENABLED','false','EMAIL_DISABLED'], ['MARKETING_DRY_RUN','true','DRY_RUN'],
    ['MARKETING_SENDGRID_API_KEY','','PROVIDER_KEY'], ['MARKETING_SENDGRID_ACCOUNT_ID','a b','PROVIDER_ACCOUNT'], ['MARKETING_SENDER_EMAIL','x','SENDER_ADDRESS'],
    ['MARKETING_SENDER_NAME','a\nb','SENDER_NAME'], ['MARKETING_UNSUBSCRIBE_SECRET','short','UNSUBSCRIBE'], ['MARKETING_PUBLIC_API_URL','http://example.invalid','UNSUBSCRIBE'],
    ['MARKETING_SENDGRID_WEBHOOK_KEYS','','WEBHOOK']])('%s=%s blocks live delivery', async (key, value, blocker) => {
    expect(liveBlockers()).toEqual([]);
    process.env[key] = value;
    expect(liveBlockers()).toContain(blocker);
    const transport = jest.fn();
    expect(await send(transport)).toEqual({ outcome: 'REJECTED', code: 'LIVE_DISABLED' });
    expect(transport).not.toHaveBeenCalled();
  });
  test('nothing is available with default settings', () => {
    expect(liveBlockers({})).toEqual(['MARKETING_DISABLED','EMAIL_DISABLED','DRY_RUN','PROVIDER_KEY','PROVIDER_ACCOUNT','SENDER_ADDRESS','SENDER_NAME','UNSUBSCRIBE','WEBHOOK']);
  });
});

const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
db('Email campaigns', () => {
  beforeAll(f.start, 30000);
  afterAll(f.stop, 30000);
  beforeEach(() => f.settings());
  const event = (status: 'DRAFT'|'VERIFIED', scopeId = f.scopeId, createdBy = f.admin.id) => prisma.marketingEvent.create({ data: { scopeId, createdBy, name: 'Diwali ' + randomUUID().slice(0, 6),
    category: 'FESTIVAL', year: 2027, eventDate: new Date('2027-10-29'), status, dateSource: 'Test' } });
  const offer = async (state: 'APPROVED'|'DRAFT'|'REJECTED', expiresAt = new Date(Date.now() + 86400000), user = f.admin, by = f.reviewer) => {
    const row = await prisma.marketingPromotion.create({ data: { scopeId: 'dealer:' + user.dealerId, createdBy: user.id, name: 'Offer', discountType: 'PERCENTAGE', discountValue: 5,
      startsAt: new Date(Date.now() - 86400000), expiresAt, status: state === 'APPROVED' ? 'APPROVED' : 'DRAFT' } });
    if (state !== 'DRAFT') await prisma.marketingApproval.create({ data: { scopeId: row.scopeId, promotionId: row.id, revision: 1, submittedBy: user.id, reviewerId: by.id, status: state, reviewedAt: new Date(Date.now() + 5) } });
    return row;
  };
  const dry = (row: { id: string; revision: number; updatedAt: string | Date }, user = f.admin) => api('post', 'emails/' + row.id + '/dry-run', user).send(v(row));
  const deliveries = (campaignId: string) => prisma.marketingDelivery.findMany({ where: { campaignId }, include: { recipient: true } });

  describe('drafts', () => {
    test('creates, lists, edits and audits a draft', async () => {
      const row = await f.draft({ name: 'Find 50% me', description: 'D' });
      expect(row).toMatchObject({ stage: 'DRAFT', revision: 1, recipients: 0, audience: null, content: { language: 'en', subject: f.content.subject, textBody: null } });
      const list = async (query: object, user = f.admin) => (await api('get', 'emails', user).query(query).expect(200)).body.data;
      expect(await list({ search: '50%', stage: 'DRAFT' })).toMatchObject({ total: 1, items: [{ id: row.id }] });
      expect(await list({ search: '50%', stage: 'APPROVED' })).toMatchObject({ total: 0 });
      expect(await list({ search: '50%' }, f.foreign)).toMatchObject({ total: 0 });
      const edit = (campaign: object, version: object = v(row)) => api('patch', 'emails/' + row.id).send({ ...version, campaign: { name: 'New', content: f.content, ...campaign } });
      expect((await edit({ content: { ...f.content, subject: 'Changed' } }).expect(200)).body.data).toMatchObject({ name: 'New', revision: 2, content: { subject: 'Changed', revision: 2 } });
      await edit({}).expect(409);
      const actions = await prisma.marketingAuditLog.findMany({ where: { entityId: row.id }, orderBy: { createdAt: 'asc' } });
      expect(actions.map(a => a.action)).toEqual(['EMAIL_CAMPAIGN_CREATED','EMAIL_CAMPAIGN_EDITED']);
      const log = (await api('get', 'audit-logs').query({ includeEmail: 'true' }).expect(200)).body.data.items;
      expect(log[0]).toMatchObject({ action: 'EMAIL_CAMPAIGN_EDITED', entityType: 'MarketingCampaign' });
      expect((await api('get', 'audit-logs').expect(200)).body.data.items).toEqual([]);
    });
    test('refuses privileged fields and bad input', async () => {
      const bad = (body: object) => api('post', 'emails').send({ name: 'X', content: f.content, ...body }).expect(400);
      for (const extra of [{ status: 'APPROVED' }, { stage: 'APPROVED' }, { scopeId: f.foreignScope }, { createdBy: f.foreign.id }, { mode: 'LIVE' }, { scheduledAt: new Date() }, { content: undefined }, { templateId: randomUUID() }]) await bad(extra);
      const field = async (part: object) => (await bad({ content: { ...f.content, ...part } })).body.error.message;
      expect(await field({ body: '<script>x</script>' })).toBe('body: UNSAFE_HTML');
      expect(await field({ body: '<p>{{{customerName}}}</p>' })).toBe('body: MALFORMED_VARIABLE');
      expect(await field({ body: '<a href="javascript:x">x</a>' })).toBe('body: UNSAFE_URL');
      expect(await field({ subject: '{{aadhaarNumber}}' })).toBe('subject: UNKNOWN_VARIABLE');
      expect(await field({ subject: 'a\r\nBcc: x@example.invalid' })).toMatch(/^subject: /);
    });
    test('copies a template and never follows its later versions', async () => {
      const template = (await api('post', 'templates').send({ name: 'T', channel: 'EMAIL', language: 'hi', category: 'CUSTOM_CONTENT', subject: 'नमस्ते', body: '<p>One</p>', ctaText: 'Go', ctaUrl: 'https://example.invalid/?a=1&b=2' }).expect(201)).body.data;
      const row = await f.draft({ content: undefined, templateId: template.id });
      expect(row.content).toMatchObject({ language: 'hi', subject: 'नमस्ते', body: '<p>One</p>\n<p><a href="https://example.invalid/?a=1&#38;b=2">Go</a></p>' });
      await api('patch', 'templates/' + template.id).send({ version: 1, updatedAt: template.updatedAt, template: { channel: 'EMAIL', language: 'hi', category: 'CUSTOM_CONTENT', subject: 'नया', body: '<p>Two</p>' } }).expect(200);
      expect((await f.current(row.id)).content.subject).toBe('नमस्ते');
      await api('post', 'emails').send({ name: 'X', templateId: template.id }).expect(400);
      await api('post', 'emails', f.foreign).send({ name: 'X', templateId: template.id }).expect(404);
    });
    test('links only records of the same owner', async () => {
      const own = { audienceId: (await f.audience('Own')).id, eventId: (await event('VERIFIED')).id, promotionId: (await offer('APPROVED')).id };
      expect(await f.draft(own)).toMatchObject({ audience: { id: own.audienceId }, event: { id: own.eventId }, promotion: { id: own.promotionId } });
      const other = { audienceId: (await f.audience('Foreign', f.foreign)).id, eventId: (await event('VERIFIED', f.foreignScope, f.foreign.id)).id,
        promotionId: (await offer('APPROVED', undefined, f.foreign, f.foreignReviewer)).id };
      for (const [key, id] of Object.entries(other)) await api('post', 'emails').send({ name: 'X', content: f.content, [key]: id }).expect(404);
    });
    test('accepts only an approved, unexpired offer', async () => {
      const make = async (id: string) => (await api('post', 'emails').send({ name: 'X', content: f.content, promotionId: id })).body.error?.code;
      expect(await make((await offer('DRAFT')).id)).toBe('APPROVAL_REQUIRED');
      expect(await make((await offer('REJECTED')).id)).toBe('APPROVAL_REQUIRED');
      expect(await make((await offer('APPROVED', new Date(Date.now() - 1000))).id)).toBe('PROMOTION_EXPIRED');
    });
    test('other owners, staff and anonymous callers have no access', async () => {
      const row = await f.draft({});
      for (const path of ['', '/recipients', '/preview']) {
        await api('get', 'emails/' + row.id + path, f.foreign).expect(404);
        await api('get', 'emails/' + row.id + path, f.staff).expect(403);
        await api('get', 'emails/' + row.id + path).query({ scopeId: f.foreignScope }).expect(403);
        await request(app).get('/api/marketing/emails/' + row.id + path).query({ scopeId: f.scopeId }).expect(401);
      }
      for (const path of ['recipients','submit','dry-run']) await api('post', 'emails/' + row.id + '/' + path, f.foreign).send(v(row)).expect(404);
      await api('patch', 'emails/' + row.id, f.foreign).send({ ...v(row), campaign: { name: 'X', content: f.content } }).expect(404);
      await api('post', 'emails/' + row.id + '/dry-run', f.staff).send(v(row)).expect(403);
    });
    test('shows only email campaigns', async () => {
      const row = await prisma.marketingCampaign.create({ data: { scopeId: f.scopeId, createdBy: f.admin.id, name: 'Social' } });
      await prisma.marketingContent.create({ data: { scopeId: f.scopeId, createdBy: f.admin.id, campaignId: row.id, channel: 'FACEBOOK', caption: 'x' } });
      await api('get', 'emails/' + row.id).expect(404);
      expect((await api('get', 'emails').query({ search: 'Social' }).expect(200)).body.data.total).toBe(0);
    });
  });

  describe('recipients', () => {
    test('stores each eligible address once and only minimal data', async () => {
      const city = 'Snapshot';
      const audienceId = await f.group(city, ['snap-a','snap-b']);
      await f.lead(city, '  ' + mail('SNAP-A') + ' ');
      await f.lead(city, 'broken'); await f.lead(city, null); await f.lead(city, mail('snap-missing'));
      for (const status of ['WITHDRAWN','UNSUBSCRIBED','SUPPRESSED'] as const) { await f.lead(city, mail('snap-' + status)); await f.consent(mail('snap-' + status).toLowerCase(), status); }
      const row = await f.draft({ audienceId });
      await api('get', 'audiences/' + audienceId + '/preview').expect(200);
      expect(await prisma.marketingRecipient.count({ where: { campaignId: row.id } })).toBe(0);
      expect(await f.prepare(row)).toMatchObject({ recipients: 2, counts: { matched: 9, missingEmail: 1, invalidEmail: 1, duplicateRecords: 1, uniqueEmails: 6, eligible: 2,
        exclusions: { MISSING: 1, WITHDRAWN: 1, UNSUBSCRIBED: 1, SUPPRESSED: 1 } } });
      const stored = await prisma.marketingRecipient.findMany({ where: { campaignId: row.id }, orderBy: { email: 'asc' } });
      expect(stored.map(r => r.email)).toEqual([mail('snap-a'), mail('snap-b')]);
      await f.prepare(row);
      expect(await prisma.marketingRecipient.findMany({ where: { campaignId: row.id }, orderBy: { email: 'asc' } })).toEqual(stored);
      expect(await prisma.marketingAuditLog.count({ where: { entityId: row.id, action: 'EMAIL_RECIPIENTS_PREPARED' } })).toBe(1);
      expect(await prisma.marketingDelivery.count({ where: { campaignId: row.id } })).toBe(0);
      const page = (await api('get', 'emails/' + row.id + '/recipients').expect(200)).body.data;
      expect(page).toMatchObject({ total: 2, items: [{ email: 's***@example.invalid', outcome: 'ELIGIBLE', dryRun: null, live: null }, {}] });
      expect(JSON.stringify(page)).not.toContain('snap-a');
    });
    test('concurrent preparation leaves one complete set', async () => {
      const row = await f.draft({ audienceId: await f.group('Race', ['race-a','race-b']) });
      const both = await Promise.all([1, 2].map(() => api('post', 'emails/' + row.id + '/recipients').send(v(row))));
      expect(both.map(r => r.status).filter(s => s !== 200 && s !== 409)).toEqual([]);
      expect(both.some(r => r.status === 200)).toBe(true);
      expect(await prisma.marketingRecipient.count({ where: { campaignId: row.id } })).toBe(2);
    });
    test('a changed audience needs a new preparation', async () => {
      const audienceId = await f.group('Stale', ['stale-a']);
      const row = await f.draft({ audienceId });
      const submit = () => api('post', 'emails/' + row.id + '/submit').send(v(row));
      expect((await submit().expect(409)).body.error.code).toBe('RECIPIENTS_REQUIRED');
      await f.prepare(row);
      const audience = (await api('get', 'audiences/' + audienceId).expect(200)).body.data;
      await api('patch', 'audiences/' + audienceId).send({ updatedAt: audience.updatedAt, audience: { name: 'S', sources: ['RAW_LEAD'], locations: ['Stale','Snapshot'] } }).expect(200);
      expect((await submit().expect(409)).body.error.code).toBe('RECIPIENTS_REQUIRED');
      expect((await f.prepare(row)).recipients).toBe(3);
      await submit().expect(200);
      const other = (await f.audience('Other')).id;
      const next = await f.draft({ audienceId });
      await f.prepare(next);
      expect((await api('patch', 'emails/' + next.id).send({ ...v(next), campaign: { name: 'N', content: f.content, audienceId: other } }).expect(200)).body.data.recipients).toBe(0);
    });
    test('an approved campaign cannot gain recipients', async () => {
      const audienceId = await f.group('Fixed', ['fixed-a']);
      const row = await f.approved({ audienceId });
      await f.lead('Fixed', mail('fixed-b')); await f.consent(mail('fixed-b'));
      await api('post', 'emails/' + row.id + '/recipients').send(v(row)).expect(409);
      const audience = (await api('get', 'audiences/' + audienceId).expect(200)).body.data;
      await api('patch', 'audiences/' + audienceId).send({ updatedAt: audience.updatedAt, audience: { name: 'S', sources: ['RAW_LEAD'] } }).expect(409);
      expect((await dry(row).expect(200)).body.data).toMatchObject({ simulated: true, provider: 'MOCK', processed: 1, deliveries: { dryRun: { passed: 1 } } });
      expect((await deliveries(row.id)).map(d => d.recipient!.email)).toEqual([mail('fixed-a')]);
    });
  });

  describe('approval', () => {
    test('needs a verified event and every value', async () => {
      const audienceId = await f.group('Ready', ['ready-a']);
      const submit = async (fields: object) => {
        const row = await f.draft({ audienceId, ...fields });
        await f.prepare(row);
        return (await api('post', 'emails/' + row.id + '/submit').send(v(row))).body.error;
      };
      expect(await submit({ eventId: (await event('DRAFT')).id })).toMatchObject({ code: 'EVENT_UNVERIFIED' });
      expect(await submit({ content: { ...f.content, body: '<p>{{website}}</p>' } })).toMatchObject({ message: 'body: MISSING_VALUE' });
      expect(await submit({ eventId: (await event('VERIFIED')).id, content: { ...f.content, body: '<p>{{festivalName}}</p>' } })).toBeUndefined();
      const none = await f.draft({});
      expect((await api('post', 'emails/' + none.id + '/submit').send(v(none)).expect(400)).body.error.message).toBe('audienceId: REQUIRED');
    });
    test('both parts need an independent decision and then stay fixed', async () => {
      const row = await f.draft({ audienceId: await f.group('Both', ['both-a']) });
      await f.prepare(row);
      const sent = await f.submit(row);
      expect(sent.stage).toBe('PENDING_APPROVAL');
      await api('post', 'approvals/' + sent.approvals.campaign!.id + '/decision').send({ revision: 1, action: 'approve' }).expect(403);
      await f.decide(sent.approvals.campaign!.id, 'approve');
      const half = await f.current(row.id);
      expect(half.stage).toBe('PENDING_APPROVAL');
      expect((await dry(half).expect(409)).body.error.code).toBe('APPROVAL_REQUIRED');
      await f.decide(sent.approvals.content!.id, 'approve');
      const full = await f.current(row.id);
      expect(full.stage).toBe('APPROVED');
      await api('patch', 'emails/' + row.id).send({ ...v(full), campaign: { name: 'X', content: f.content } }).expect(409);
      await expect(prisma.marketingContent.update({ where: { id: full.content.id }, data: { htmlBody: '<p>Changed</p>' } })).rejects.toThrow('immutable');
      await expect(prisma.marketingCampaign.update({ where: { id: row.id }, data: { audienceId: null } })).rejects.toThrow('immutable');
      expect((await dry({ ...full, revision: 2 }).expect(409)).body.error.code).toBe('STALE_REVISION');
    });
    test('a rejected campaign continues as a copy', async () => {
      const row = await f.draft({ audienceId: await f.group('Reject', ['reject-a']) });
      await f.prepare(row);
      const sent = await f.submit(row);
      await f.decide(sent.approvals.content!.id, 'reject');
      const rejected = await f.current(row.id);
      expect(rejected).toMatchObject({ stage: 'REJECTED', approvals: { content: { comments: 'No' } } });
      expect((await api('get', 'emails').query({ stage: 'REJECTED' }).expect(200)).body.data.items.map((r: { id: string }) => r.id)).toEqual([row.id]);
      await dry(rejected).expect(409);
      const copy = (await api('post', 'emails/' + row.id + '/duplicate').send({ name: 'Copy' }).expect(201)).body.data;
      expect(copy).toMatchObject({ stage: 'DRAFT', name: 'Copy', recipients: 0, content: { body: f.content.body }, approvals: { campaign: null, content: null } });
    });
    test('cancellation closes open reviews and execution', async () => {
      const row = await f.draft({ audienceId: await f.group('Cancel', ['cancel-a']) });
      await f.prepare(row);
      const sent = await f.submit(row);
      const cancelled = (await api('post', 'emails/' + row.id + '/cancel').send({ ...v(sent), reason: 'Not needed' }).expect(200)).body.data;
      expect(cancelled).toMatchObject({ stage: 'CANCELLED', cancellationReason: 'Not needed', approvals: { campaign: { status: 'CANCELLED' }, content: { status: 'CANCELLED' } } });
      await api('post', 'approvals/' + sent.approvals.campaign!.id + '/decision', f.reviewer).send({ revision: 1, action: 'approve' }).expect(409);
      await dry(cancelled).expect(409);
      await api('post', 'emails/' + row.id + '/cancel').send({ ...v(cancelled), reason: 'Again' }).expect(409);
    });
  });

  describe('rendering', () => {
    test('previews a person and escapes their data', async () => {
      const audienceId = (await f.audience('Render')).id;
      await f.lead('Render', mail('render-a'), '<b>A</b> {{website}}'); await f.consent(mail('render-a'));
      const offerRow = await offer('APPROVED');
      const row = await f.draft({ audienceId, promotionId: offerRow.id, eventId: (await event('DRAFT')).id, content: { ...f.content, body: '<p>{{customerName}} {{discount}} {{companyName}}</p>' } });
      await f.prepare(row);
      const sample = (await api('get', 'emails/' + row.id + '/preview').expect(200)).body.data;
      expect(sample).toMatchObject({ subject: 'Hello Sample Customer', sample: true, to: null, missing: [], warnings: ['EVENT_UNVERIFIED'] });
      const { id: recipientId } = (await api('get', 'emails/' + row.id + '/recipients').expect(200)).body.data.items[0];
      const out = (await api('get', 'emails/' + row.id + '/preview').query({ recipientId }).expect(200)).body.data;
      expect(out.html).toContain('<p>&#60;b&#62;A&#60;/b&#62; {{website}} 5% Dealer ' + f.dealerId.slice(0, 8) + '</p>');
      expect(out.text).toContain('<b>A</b> {{website}} 5%');
      expect(out.text).toContain('Unsubscribe: https://example.invalid/unsubscribe');
      expect(out).toMatchObject({ sample: false, to: 'r***@example.invalid' });
      await api('get', 'emails/' + row.id + '/preview').query({ recipientId: randomUUID() }).expect(404);
      expect(await prisma.marketingDelivery.count({ where: { campaignId: row.id } })).toBe(0);
    });
    test('prepares a test message only for the signed-in user', async () => {
      const row = await f.draft({});
      const out = (await api('post', 'emails/' + row.id + '/test').send({}).expect(200)).body.data;
      expect(out).toMatchObject({ simulated: true, provider: 'MOCK', passed: true, to: f.admin.id[0] + '***@example.invalid', senderConfigured: false });
      await api('post', 'emails/' + row.id + '/test').send({ to: 'other@example.invalid' }).expect(400);
      expect(await prisma.marketingDelivery.count({ where: { campaignId: row.id } })).toBe(0);
    });
  });

  describe('dry run', () => {
    test('checks consent again for every person', async () => {
      const row = await f.approved({ audienceId: await f.group('Recheck', ['re-ok','re-withdrawn','re-unsub','re-suppressed','re-moved']) });
      const consent = async (name: string, operation: string) => {
        const c = await prisma.marketingConsent.findFirstOrThrow({ where: { scopeId: f.scopeId, email: mail(name) } });
        await api('post', 'consents').send({ email: mail(name), operation, source: 'OTHER', evidence: 'Synthetic change', updatedAt: c.updatedAt.toISOString() }).expect(200);
      };
      await consent('re-withdrawn', 'WITHDRAW'); await consent('re-unsub', 'UNSUBSCRIBE'); await consent('re-suppressed', 'SUPPRESS');
      await prisma.rawLead.updateMany({ where: { email: mail('re-moved') }, data: { dealerId: f.foreignId } });
      expect(await f.current(row.id)).toMatchObject({ recipients: 5, eligibleNow: 2, excludedNow: 3 });
      const result = (await dry(row).expect(200)).body.data;
      expect(result.deliveries).toEqual({ dryRun: { passed: 1, failed: 0, excluded: 4, waiting: 0 }, live: { waiting: 0, accepted: 0, delivered: 0, failed: 0, uncertain: 0, cancelled: 0 } });
      const rows = await deliveries(row.id);
      expect(Object.fromEntries(rows.map(d => [d.recipient!.email.split('-')[1], d.errorCode]))).toEqual({ ok: null, withdrawn: 'WITHDRAWN', unsub: 'UNSUBSCRIBED', suppressed: 'SUPPRESSED', moved: 'SOURCE_CHANGED' });
      expect(rows.every(d => d.mode === 'DRY_RUN' && d.providerId === null)).toBe(true);
      const page = (await api('get', 'emails/' + row.id + '/recipients').expect(200)).body.data.items;
      expect(page.map((r: { dryRun: { state: string } }) => r.dryRun.state).sort()).toEqual(['CANCELLED','CANCELLED','CANCELLED','CANCELLED','DRY_RUN_PASSED']);
      // The approval survives, and repeating the run changes nothing.
      expect((await f.current(row.id)).stage).toBe('APPROVED');
      expect((await dry(row).expect(200)).body.data).toMatchObject({ processed: 0, deliveries: { dryRun: { passed: 1, excluded: 4 } } });
      expect(await deliveries(row.id)).toEqual(rows);
    });
    test('concurrent runs never repeat a person', async () => {
      const row = await f.approved({ audienceId: await f.group('Twice', ['twice-a','twice-b','twice-c']) });
      const provider = new MockEmailProvider();
      const run = f.publisher();
      const results = await Promise.allSettled([1, 2, 3].map(() => dryRunEmail(run, row.id, v(row), provider)));
      for (const r of results) if (r.status === 'rejected') expect(r.reason).toMatchObject({ code: 'DATABASE_CONFLICT' });
      await dryRunEmail(run, row.id, v(row), provider);
      const rows = await deliveries(row.id);
      expect(rows).toHaveLength(3);
      expect(rows.every(d => d.attemptCount === 1 && d.completedAt)).toBe(true);
    });
    test('works in batches', async () => {
      const row = await f.approved({ audienceId: await f.group('Batch', Array.from({ length: 27 }, (_v, i) => 'batch-' + i)) });
      expect((await dry(row).expect(200)).body.data).toMatchObject({ processed: 25, deliveries: { dryRun: { passed: 25, waiting: 2 } } });
      expect((await dry(row).expect(200)).body.data).toMatchObject({ processed: 2, deliveries: { dryRun: { passed: 27, waiting: 0 } } });
    }, 30000);
    test('records provider failures and missing names', async () => {
      const audienceId = await f.group('Fail', ['fail-a','fail-b']);
      await f.lead('Fail', mail('fail-b'), 'Another Person');
      const row = await f.approved({ audienceId });
      const provider = new MockEmailProvider(() => ({ outcome: 'REJECTED', code: 'PROVIDER_REFUSED' }));
      expect(await dryRunEmail(f.publisher(), row.id, v(row), provider)).toMatchObject({ deliveries: { dryRun: { passed: 0, failed: 2 } } });
      expect(provider.sent).toHaveLength(1);
      expect((await deliveries(row.id)).map(d => [d.errorCode, d.failureReason]).sort()).toEqual([['MISSING_VALUE','customerName'], ['PROVIDER_REFUSED',null]]);
      expect(await prisma.marketingAuditLog.count({ where: { action: 'EMAIL_DELIVERY_FAILED', entityId: { in: (await deliveries(row.id)).map(d => d.id) } } })).toBe(2);
    });
    test('needs the switches and has no live option', async () => {
      const row = await f.approved({ audienceId: await f.group('Flags', ['flags-a']) });
      const code = async (extra: Record<string, string>) => { f.settings(extra); return (await dry(row)).body.error?.code; };
      expect(await code({ MARKETING_ENABLED: 'false' })).toBe('MARKETING_DISABLED');
      expect(await code({ MARKETING_EMAIL_ENABLED: 'false' })).toBe('EMAIL_DISABLED');
      expect(await code({ MARKETING_DRY_RUN: 'false' })).toBe('INVALID_TRANSITION');
      f.settings();
      await api('post', 'emails/' + row.id + '/dry-run').send({ ...v(row), mode: 'LIVE' }).expect(400);
      await api('post', 'emails/' + row.id + '/dry-run?mode=LIVE').send(v(row)).expect(400);
      for (const path of ['send','execute','schedule','publish']) await api('post', 'emails/' + row.id + '/' + path).send(v(row)).expect(404);
      expect(await deliveries(row.id)).toEqual([]);
      await expect(f.publisher()(ctx => startExecution({ ...ctx, permissions: ['MARKETING_MANAGE'] }, row.id, v(row), 'LIVE'))).rejects.toMatchObject({ code: 'LIVE_DISABLED' });
      f.live();
      await expect(f.publisher()(ctx => startExecution({ ...ctx, permissions: ['MARKETING_MANAGE'] }, row.id, v(row), 'LIVE'))).rejects.toMatchObject({ code: 'LIVE_DISABLED' });
    });
    test('stops when the offer expires or the reviewer leaves', async () => {
      const promotion = await offer('APPROVED', new Date(Date.now() + 1500));
      const row = await f.approved({ audienceId: await f.group('Expire', ['expire-a']), promotionId: promotion.id });
      await new Promise(resolve => setTimeout(resolve, 1600));
      expect((await dry(row).expect(409)).body.error.code).toBe('PROMOTION_EXPIRED');
      const other = await f.approved({ audienceId: await f.group('Leaver', ['leaver-a']) });
      await prisma.user.update({ where: { id: f.reviewer.id }, data: { isActive: false } });
      try { expect((await dry(other).expect(409)).body.error.code).toBe('APPROVAL_REQUIRED'); }
      finally { await prisma.user.update({ where: { id: f.reviewer.id }, data: { isActive: true } }); }
    });
  });

  describe('live state handling with a mock provider', () => {
    const started = async (city: string, names: string[]) => {
      const row = await f.approved({ audienceId: await f.group(city, names) });
      f.live();
      await f.publisher()(ctx => startExecution(ctx, row.id, v(row), 'LIVE'));
      return { row, ids: (await deliveries(row.id)).map(d => d.id) };
    };
    test.each([
      ['accepted', { outcome: 'ACCEPTED', messageId: 'm-1' }, { status: 'PROVIDER_ACCEPTED', providerId: 'm-1', completedAt: null, errorCode: null }],
      ['refused', { outcome: 'REJECTED', code: 'PROVIDER_REFUSED' }, { status: 'FAILED', providerId: null, errorCode: 'PROVIDER_REFUSED' }],
      ['uncertain', { outcome: 'UNCERTAIN', code: 'NO_RESPONSE' }, { status: 'UNCERTAIN', providerId: null, completedAt: null, errorCode: 'NO_RESPONSE' }],
    ] as [string, EmailOutcome, object][])('%s once, with no automatic repeat', async (name, outcome, expected) => {
      const { row, ids: [id] } = await started('Live ' + name, ['live-' + name]);
      const provider = new MockEmailProvider(() => outcome);
      await attemptDelivery(f.publisher(), id, provider);
      await attemptDelivery(f.publisher(), id, provider);
      expect(provider.sent).toHaveLength(1);
      expect((await deliveries(row.id))[0]).toMatchObject({ mode: 'LIVE', attemptCount: 1, ...expected });
      const message = provider.sent[0];
      expect(message.headers).toEqual({ 'List-Unsubscribe': expect.stringMatching(/^<https:\/\/api\.example\.invalid\/api\/marketing\/public\/unsubscribe\/[\w-]{64}>$/), 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
      expect(message.html).toMatch(/<a href="https:\/\/app\.example\.invalid\/unsubscribe#[\w-]{64}">Unsubscribe<\/a>/);
      f.settings();
      // Simulated and live figures stay apart.
      expect((await f.current(row.id)).deliveries.dryRun).toEqual({ passed: 0, failed: 0, excluded: 0, waiting: 0 });
      expect((await f.current(row.id)).stage).toBe('APPROVED');
    });
    test('a provider that throws is uncertain, and concurrent attempts send once', async () => {
      const { row, ids: [id] } = await started('Live race', ['live-race']);
      const provider = new MockEmailProvider(async () => { await new Promise(resolve => setTimeout(resolve, 50)); throw new Error('x'); });
      await Promise.allSettled([1, 2, 3].map(() => attemptDelivery(f.publisher(), id, provider)));
      await attemptDelivery(f.publisher(), id, provider);
      expect(provider.sent).toHaveLength(1);
      expect((await deliveries(row.id))[0].status).toBe('UNCERTAIN');
    });
    test('an opt-out between start and attempt stops the message', async () => {
      const { row, ids: [id] } = await started('Live late', ['live-late']);
      await prisma.marketingConsent.updateMany({ where: { email: mail('live-late') }, data: { status: 'UNSUBSCRIBED', withdrawnAt: new Date() } });
      const provider = new MockEmailProvider();
      await attemptDelivery(f.publisher(), id, provider);
      expect(provider.sent).toHaveLength(0);
      expect((await deliveries(row.id))[0]).toMatchObject({ status: 'CANCELLED', errorCode: 'UNSUBSCRIBED', attemptCount: 0 });
    });
    test('a switch turned off or another owner stops the attempt', async () => {
      const { row, ids: [id] } = await started('Live off', ['live-off']);
      const provider = new MockEmailProvider();
      process.env.MARKETING_DRY_RUN = 'true';
      await expect(attemptDelivery(f.publisher(), id, provider)).rejects.toMatchObject({ code: 'LIVE_DISABLED' });
      f.live();
      await expect(attemptDelivery(f.publisher(f.foreign), id, provider)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      const cancelled = await f.current(row.id);
      await api('post', 'emails/' + row.id + '/cancel').send({ ...v(cancelled), reason: 'Stop' }).expect(200);
      await expect(attemptDelivery(f.publisher(), id, provider)).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
      expect(provider.sent).toHaveLength(0);
      expect((await deliveries(row.id))[0]).toMatchObject({ status: 'CANCELLED', errorCode: 'CAMPAIGN_CANCELLED' });
    });
  });

  test('metrics separate owners and simulations', async () => {
    f.settings();
    const metrics = async (user = f.admin) => (await api('get', 'emails/metrics', user).expect(200)).body.data;
    const own = await metrics();
    expect(own.recipients).toBe(own.eligible + own.excluded);
    expect(own.deliveries.dryRun.passed).toBe(await prisma.marketingDelivery.count({ where: { scopeId: f.scopeId, mode: 'DRY_RUN', status: 'PROCESSING', completedAt: { not: null } } }));
    expect(own.deliveries.live).toMatchObject({ accepted: 1, uncertain: 2, delivered: 0 });
    expect(await metrics(f.foreign)).toMatchObject({ campaigns: 0, recipients: 0, deliveries: { dryRun: { passed: 0 }, live: { accepted: 0 } } });
  });
  test('configuration reports presence and never values', async () => {
    const read = async () => (await api('get', 'emails/configuration').expect(200));
    expect((await read()).body.data).toMatchObject({ emailRequested: true, dryRun: true, liveAvailable: false, senderVerification: 'NOT_CHECKED', queue: 'UNAVAILABLE', configured: { providerKey: false, senderAddress: false } });
    f.live();
    const { body, text } = await read();
    expect(body.data).toMatchObject({ dryRun: false, liveAvailable: false, configured: { providerKey: true, providerAccount: true, senderAddress: true, unsubscribe: true, webhook: true } });
    expect(text).not.toMatch(/SG\.|example\.invalid|acct-/);
  });
});

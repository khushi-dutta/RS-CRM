import { generateKeyPairSync, randomUUID, sign } from 'crypto';
import request from 'supertest';
import { prisma } from '../../lib/clients';
import { app } from '../../index';
import { verifySignature } from '../services/provider-events';
import { attemptDelivery, startExecution } from '../services/emails';
import { MockEmailProvider } from '../services/email-provider';
import { unsubscribeToken } from '../services/unsubscribe';
import { emailFixture } from './email-fixture';

const f = emailFixture();
const { api, v, mail } = f;
// Several full approval flows run in one test. The default of five seconds is too short on a busy machine.
jest.setTimeout(20000);
const pair = () => generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const [keys, otherKeys] = [pair(), pair()];
const publicKey = (k: typeof keys) => k.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const other = f.account + '-b';
const webhookKeys = f.account + ':' + publicKey(keys) + ',' + other + ':' + publicKey(otherKeys);
const signed = (body: string, k = keys, timestamp = String(Math.floor(Date.now() / 1000))) => ({ timestamp,
  signature: sign('sha256', Buffer.concat([Buffer.from(timestamp), Buffer.from(body)]), k.privateKey).toString('base64') });

test('verifies exact bytes with the matching key', () => {
  const body = '[{"a": 1}]';
  const { timestamp, signature } = signed(body);
  const check = (b = body, t = timestamp, s = signature, k = publicKey(keys)) => verifySignature(k, s, t, Buffer.from(b));
  expect(check()).toBe(true);
  expect(check('[{"a":1}]')).toBe(false);
  expect(check(body, String(Number(timestamp) + 1))).toBe(false);
  expect(check(body, timestamp, signature, publicKey(otherKeys))).toBe(false);
  for (const s of ['', 'x', 'AAAA']) expect(check(body, timestamp, s)).toBe(false);
  expect(check(body, timestamp, signature, 'not a key')).toBe(false);
});

const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
db('Unsubscribe links and provider events', () => {
  beforeAll(f.start, 30000);
  afterAll(f.stop, 30000);
  beforeEach(() => f.live(webhookKeys));
  const now = () => Math.floor(Date.now() / 1000);
  // A synthetic live delivery accepted by the mock provider.
  const sent = async (name: string, user = f.admin, by = f.reviewer, shared?: string) => {
    f.settings();
    const city = 'City ' + randomUUID().slice(0, 8);
    let audienceId: string;
    if (shared) { await f.lead(city, shared, 'Asha Rao', user.dealerId!); await f.consent(shared, 'GRANTED', 'dealer:' + user.dealerId); audienceId = (await f.audience(city, user)).id; }
    else audienceId = await f.group(city, [name], user);
    const row = await f.approved({ audienceId }, user, by);
    f.live(webhookKeys);
    await f.publisher(user)(ctx => startExecution(ctx, row.id, v(row), 'LIVE'));
    const delivery = await prisma.marketingDelivery.findFirstOrThrow({ where: { campaignId: row.id }, include: { recipient: true } });
    await attemptDelivery(f.publisher(user), delivery.id, new MockEmailProvider());
    return { row, delivery, recipient: delivery.recipient!, email: delivery.recipient!.email };
  };
  type Sent = Awaited<ReturnType<typeof sent>>;
  const event = (s: Sent, name: string, extra = {}) => ({ event: name, email: s.email, timestamp: now(), sg_event_id: randomUUID(), sg_message_id: 'x', delivery_id: s.delivery.id, ...extra });
  // Requests without a session are limited by address, so each test uses its own.
  let address = 0;
  const from = () => '203.0.113.' + address;
  beforeEach(() => { address++; });
  const post = (events: unknown, account = f.account, k = keys, change = {}) => {
    const body = JSON.stringify(events);
    const h = { ...signed(body, k), ...change };
    return request(app).post('/api/marketing/webhooks/sendgrid/' + account).set('Content-Type', 'application/json').set('X-Forwarded-For', from())
      .set('X-Twilio-Email-Event-Webhook-Signature', h.signature).set('X-Twilio-Email-Event-Webhook-Timestamp', h.timestamp).send(body);
  };
  const receive = async (events: unknown, account = f.account, k = keys) => (await post(events, account, k).expect(200)).body.data;
  const state = async (s: Sent) => prisma.marketingDelivery.findUniqueOrThrow({ where: { id: s.delivery.id } });
  const consentOf = (email: string, scopeId = f.scopeId) => prisma.marketingConsent.findFirst({ where: { email, scopeId } });
  const block = (email: string, accountKey = f.account) => prisma.marketingProviderSuppression.findFirst({ where: { email, accountKey } });
  const outcome = async (s: Sent, user = f.admin) => (await api('get', 'emails/' + s.row.id + '/recipients', user).expect(200)).body.data.items[0].outcome;

  describe('unsubscribe', () => {
    const open = (token: string, method: 'get'|'post' = 'post') => request(app)[method]('/api/marketing/public/unsubscribe/' + token).set('X-Forwarded-For', from());
    test('works once per person, without a session, and stays recorded', async () => {
      const s = await sent('unsub-a');
      const token = unsubscribeToken(s.recipient)!;
      expect(token).toMatch(/^[\w-]{64}$/);
      expect(Buffer.from(token, 'base64url').toString('latin1')).not.toContain('example');
      const first = await open(token).set('Content-Type', 'application/x-www-form-urlencoded').send('List-Unsubscribe=One-Click').expect(200);
      expect(first.body).toEqual({ success: true, data: { status: 'UNSUBSCRIBED' } });
      expect(first.headers['cache-control']).toBe('no-store');
      const row = await consentOf(s.email);
      expect(row).toMatchObject({ status: 'UNSUBSCRIBED', source: 'UNSUBSCRIBE_LINK', auditMetadata: { verification: 'RECIPIENT_ACTION' } });
      expect((await request(app).post('/api/marketing/public/unsubscribe').send({ token }).expect(200)).body).toEqual(first.body);
      expect(await consentOf(s.email)).toEqual(row);
      expect(await prisma.marketingAuditLog.findMany({ where: { entityId: row!.id } })).toMatchObject([{ action: 'CONSENT_WITHDRAWN', actorId: null, changes: { ownership: 'DEALER' } }]);
      expect(await outcome(s)).toBe('UNSUBSCRIBED');
      // The delivery and approval records remain, and consent cannot be given back here.
      expect((await state(s)).status).toBe('PROVIDER_ACCEPTED');
      await api('post', 'consents').send({ email: s.email, operation: 'GRANT', source: 'OTHER', evidence: 'Synthetic attempt', updatedAt: row!.updatedAt.toISOString() }).expect(409);
      const detail = (await api('get', 'consents/' + row!.id).expect(200)).body.data;
      expect(detail).toMatchObject({ verification: 'RECIPIENT_ACTION', history: [{ operation: 'UNSUBSCRIBE', actorId: null }, { operation: 'EXISTING' }] });
    });
    test('a multipart one-click request works', async () => {
      const s = await sent('unsub-m');
      await open(unsubscribeToken(s.recipient)!).field('List-Unsubscribe', 'One-Click').expect(200);
      expect((await consentOf(s.email))!.status).toBe('UNSUBSCRIBED');
    });
    test('opening a link changes nothing', async () => {
      const s = await sent('unsub-g');
      const token = unsubscribeToken(s.recipient)!;
      const res = await open(token, 'get').expect(303);
      expect(res.headers.location).toBe('https://app.example.invalid/unsubscribe#' + token);
      await request(app).head('/api/marketing/public/unsubscribe/' + token);
      expect((await consentOf(s.email))!.status).toBe('GRANTED');
      await open('x', 'get').expect(400);
    });
    test('refuses every altered or foreign token', async () => {
      const [a, b] = [await sent('unsub-x'), await sent('unsub-y', f.foreign, f.foreignReviewer)];
      const token = unsubscribeToken(a.recipient)!;
      const bytes = Buffer.from(token, 'base64url');
      const flipped = Buffer.from(bytes); flipped[47] ^= 1;
      const swapped = Buffer.concat([Buffer.from(b.recipient.id.replace(/-/g, ''), 'hex'), bytes.subarray(16)]);
      const moved = unsubscribeToken({ ...a.recipient, scopeId: f.foreignScope })!;
      const renamed = unsubscribeToken({ ...a.recipient, email: b.email })!;
      const unknown = unsubscribeToken({ ...a.recipient, id: randomUUID() })!;
      const messages = new Set<string>();
      for (const bad of ['x', 'a'.repeat(64), token.slice(1), token + 'A', flipped.toString('base64url'), swapped.toString('base64url'), moved, renamed, unknown])
        messages.add((await open(bad).expect(400)).body.error.message);
      for (const bad of [undefined, 5, { $ne: 1 }, [token], a.email]) await request(app).post('/api/marketing/public/unsubscribe').send({ token: bad }).expect(400);
      expect([...messages]).toEqual(['This link is not valid']);
      expect((await consentOf(a.email))!.status).toBe('GRANTED');
      expect((await consentOf(b.email, f.foreignScope))!.status).toBe('GRANTED');
      await request(app).get('/api/marketing/emails').set('Authorization', 'Bearer ' + token).query({ scopeId: f.scopeId }).expect(401);
    });
    test('works while marketing is off, after a key change, and not without a key', async () => {
      const [a, b] = [await sent('unsub-off'), await sent('unsub-key')];
      const [ta, tb] = [unsubscribeToken(a.recipient)!, unsubscribeToken(b.recipient)!];
      const old = process.env.MARKETING_UNSUBSCRIBE_SECRET!;
      f.settings({ MARKETING_ENABLED: 'false', MARKETING_EMAIL_ENABLED: 'false', MARKETING_DEALER_IDS: '' });
      await open(ta).expect(200);
      f.settings({ MARKETING_UNSUBSCRIBE_SECRET: 'n'.repeat(40) });
      await open(tb).expect(400);
      f.settings({ MARKETING_UNSUBSCRIBE_SECRET: '' });
      await open(tb).expect(503);
      expect(unsubscribeToken(b.recipient)).toBeNull();
      f.settings({ MARKETING_UNSUBSCRIBE_SECRET: 'n'.repeat(40), MARKETING_UNSUBSCRIBE_PREVIOUS_SECRETS: old });
      await open(tb).expect(200);
      expect([(await consentOf(a.email))!.status, (await consentOf(b.email))!.status]).toEqual(['UNSUBSCRIBED','UNSUBSCRIBED']);
    });
    test('a suppression stays and simultaneous clicks give one record', async () => {
      const s = await sent('unsub-s');
      await prisma.marketingConsent.updateMany({ where: { email: s.email }, data: { status: 'SUPPRESSED', suppressionReason: 'Test' } });
      const token = unsubscribeToken(s.recipient)!;
      expect((await Promise.all([1, 2, 3].map(() => open(token)))).map(r => r.status)).toEqual([200, 200, 200]);
      const row = await consentOf(s.email);
      expect(row).toMatchObject({ status: 'SUPPRESSED', suppressionReason: 'Test', withdrawnAt: expect.any(Date) });
      expect((row!.auditMetadata as { history: unknown[] }).history).toHaveLength(2);
    });
  });

  describe('webhook', () => {
    test('refuses unsigned, altered, unknown and malformed requests', async () => {
      const s = await sent('hook-bad');
      const events = [event(s, 'bounce', { type: 'bounce' })];
      const url = '/api/marketing/webhooks/sendgrid/' + f.account;
      await request(app).post(url).send(events).expect(401);
      await post(events, f.account, otherKeys).expect(401);
      await post(events, f.account, keys, { timestamp: '1' }).expect(401);
      await post(events, f.account, keys, { signature: 'x' }).expect(401);
      await post(events, 'unknown-account').expect(401);
      await post({ not: 'a list' }).expect(400);
      const huge = await post([{ x: 'x'.repeat(2.1 * 1024 * 1024) }]);
      expect(huge.status).toBe(413);
      const res = await request(app).post(url).type('json').send('[{"secret"').expect(400);
      expect(res.text).not.toContain('secret');
      expect(await prisma.marketingProviderEvent.count({ where: { deliveryId: s.delivery.id } })).toBe(0);
      expect(await consentOf(s.email)).toMatchObject({ status: 'GRANTED' });
    });
    test('confirms delivery once and ignores repeats and replays', async () => {
      const s = await sent('hook-ok');
      const events = [event(s, 'delivered')];
      expect(await receive(events)).toEqual({ applied: 1, duplicate: 0, ignored: 0 });
      const first = await state(s);
      expect(first).toMatchObject({ status: 'DELIVERED', completedAt: expect.any(Date), errorCode: null });
      // The same signed request again, the same event in another batch, and twice in one batch.
      const body = JSON.stringify(events);
      const h = signed(body);
      for (let i = 0; i < 2; i++) expect((await post(events, f.account, keys, h).expect(200)).body.data.duplicate).toBe(1);
      const next = event(s, 'processed');
      expect(await receive([events[0], next, next])).toEqual({ applied: 1, duplicate: 2, ignored: 0 });
      expect(await state(s)).toMatchObject({ status: 'DELIVERED', completedAt: first.completedAt });
      expect(await prisma.marketingProviderEvent.count({ where: { deliveryId: s.delivery.id } })).toBe(2);
      expect(await prisma.marketingAuditLog.count({ where: { entityId: s.delivery.id, action: 'EMAIL_EVENT_PROCESSED' } })).toBe(2);
    });
    test('concurrent copies are applied once', async () => {
      const s = await sent('hook-race');
      const events = [event(s, 'bounce', { type: 'bounce' })];
      const results = await Promise.all([1, 2, 3, 4].map(() => receive(events)));
      expect(results.reduce((sum, r) => sum + r.applied, 0)).toBe(1);
      expect(results.reduce((sum, r) => sum + r.duplicate, 0)).toBe(3);
      expect(await prisma.marketingProviderSuppression.count({ where: { email: s.email } })).toBe(1);
      expect(((await consentOf(s.email))!.auditMetadata as { history: unknown[] }).history).toHaveLength(2);
    });
    test('different concurrent events for one address are all kept', async () => {
      const s = await sent('hook-many');
      const list = [event(s, 'delivered', { timestamp: now() - 5 }), event(s, 'spamreport'), event(s, 'unsubscribe'), event(s, 'processed', { timestamp: now() - 9 })];
      const results = await Promise.all(list.map(e => receive([e])));
      expect(results.every(r => r.applied === 1)).toBe(true);
      expect(await prisma.marketingProviderEvent.count({ where: { deliveryId: s.delivery.id } })).toBe(4);
      expect(await state(s)).toMatchObject({ status: 'DELIVERED' });
      expect((await consentOf(s.email))!.status).toMatch(/SUPPRESSED|UNSUBSCRIBED/);
    });
    test('the order of arrival does not matter', async () => {
      const t = now() - 100;
      const make = (s: Sent) => [event(s, 'processed', { timestamp: t }), event(s, 'deferred', { timestamp: t + 1 }), event(s, 'bounce', { type: 'blocked', timestamp: t + 2 }), event(s, 'delivered', { timestamp: t + 3 })];
      const [a, b] = [await sent('order-a'), await sent('order-b')];
      for (const e of make(a)) await receive([e]);
      for (const e of make(b).reverse()) await receive([e]);
      expect([(await state(a)).status, (await state(b)).status]).toEqual(['DELIVERED','DELIVERED']);
      const c = await sent('order-c');
      await receive([event(c, 'bounce', { type: 'bounce', timestamp: t + 5 })]);
      await receive([event(c, 'delivered', { timestamp: t + 4 })]);
      expect(await state(c)).toMatchObject({ status: 'FAILED', errorCode: 'BOUNCED' });
    });
    test('an uncertain attempt is resolved by its event', async () => {
      const s = await sent('hook-unclear');
      await prisma.marketingDelivery.update({ where: { id: s.delivery.id }, data: { status: 'UNCERTAIN', errorCode: 'NO_RESPONSE' } });
      await receive([event(s, 'processed')]);
      expect(await state(s)).toMatchObject({ status: 'PROVIDER_ACCEPTED', errorCode: null });
    });
    test('ignores events that do not belong to a live message of this account', async () => {
      const s = await sent('hook-foreign');
      const e = (extra: object) => event(s, 'bounce', { type: 'bounce', ...extra });
      expect(await receive([e({ delivery_id: randomUUID() }), e({ delivery_id: undefined }), e({ email: 'other@example.invalid' }), e({ event: 'open' }), e({ event: 'constructor' }),
        e({ timestamp: now() + 86400 }), e({ sg_event_id: '' }), null, 5, { event: 'bounce' }])).toEqual({ applied: 0, duplicate: 0, ignored: 10 });
      // Correctly signed by a second account, but the message was sent through the first one.
      expect(await receive([e({})], other, otherKeys)).toEqual({ applied: 0, duplicate: 0, ignored: 1 });
      expect(await state(s)).toMatchObject({ status: 'PROVIDER_ACCEPTED' });
      const dry = await prisma.marketingRecipient.create({ data: { scopeId: f.scopeId, campaignId: s.row.id, email: mail('hook-dry') } });
      const simulated = await prisma.marketingDelivery.create({ data: { scopeId: f.scopeId, campaignId: s.row.id, contentId: s.delivery.contentId, recipientId: dry.id, channel: 'EMAIL', executionKey: 'DRY_RUN:' + dry.id, attemptCount: 1, status: 'PROCESSING' } });
      expect((await receive([e({ delivery_id: simulated.id, email: dry.email })])).ignored).toBe(1);
      expect(await prisma.marketingProviderSuppression.count({ where: { email: { in: [s.email, dry.email] } } })).toBe(0);
    });
    test('works while marketing is off', async () => {
      const s = await sent('hook-off');
      f.settings({ MARKETING_ENABLED: 'false', MARKETING_SENDGRID_WEBHOOK_KEYS: webhookKeys });
      expect((await receive([event(s, 'spamreport')])).applied).toBe(1);
      expect(await consentOf(s.email)).toMatchObject({ status: 'SUPPRESSED', suppressionReason: 'SPAM_COMPLAINT' });
    });
  });

  describe('suppression', () => {
    test.each([['bounce', { type: 'bounce' }, 'HARD_BOUNCE', 'SUPPRESSED'], ['spamreport', {}, 'SPAM_COMPLAINT', 'SUPPRESSED'], ['unsubscribe', {}, 'UNSUBSCRIBED', 'UNSUBSCRIBED'],
      ['dropped', { reason: 'Bounced Address' }, 'HARD_BOUNCE', 'SUPPRESSED'], ['dropped', { reason: 'Unsubscribed Address' }, 'UNSUBSCRIBED', 'UNSUBSCRIBED']])(
      '%s %j blocks the address', async (name, extra, reason, status) => {
        const s = await sent('block-' + randomUUID().slice(0, 8));
        await receive([event(s, name, extra)]);
        expect(await block(s.email)).toMatchObject({ reason, provider: 'SENDGRID', accountKey: f.account });
        expect(await consentOf(s.email)).toMatchObject({ status, source: 'PROVIDER_EVENT' });
        expect(await outcome(s)).toBe(status);
      });
    test.each([['bounce', { type: 'blocked' }, 'FAILED'], ['deferred', {}, 'PROVIDER_ACCEPTED'], ['dropped', { reason: 'Other' }, 'FAILED']])(
      '%s %j does not end consent', async (name, extra, status) => {
        const s = await sent('soft-' + randomUUID().slice(0, 8));
        await receive([event(s, name, extra)]);
        expect((await state(s)).status).toBe(status);
        expect(await block(s.email)).toBeNull();
        expect((await consentOf(s.email))!.status).toBe('GRANTED');
        expect(await outcome(s)).toBe('ELIGIBLE');
      });
    test('protects every owner on the shared account without revealing the other', async () => {
      const shared = mail('shared');
      const a = await sent('', f.admin, f.reviewer, shared);
      const b = await sent('', f.foreign, f.foreignReviewer, shared);
      await receive([event(a, 'spamreport')]);
      expect((await consentOf(shared, f.foreignScope))!.status).toBe('GRANTED');
      expect(await outcome(b, f.foreign)).toBe('SUPPRESSED');
      const seen = JSON.stringify([(await api('get', 'emails/' + b.row.id + '/recipients', f.foreign)).body, (await api('post', 'consents/search', f.foreign).send({ search: shared })).body,
        (await api('get', 'audit-logs', f.foreign).query({ includeEmail: 'true', includeLibrary: 'true' })).body]);
      for (const secret of [f.dealerId, a.delivery.id, a.row.id, 'SPAM_COMPLAINT']) expect(seen).not.toContain(secret);
      // Another independently configured account is not affected.
      f.live(webhookKeys, other);
      expect(await outcome(b, f.foreign)).toBe('ELIGIBLE');
      expect(await outcome(a)).toBe('SUPPRESSED');
      expect(await block(shared, other)).toBeNull();
    });
    test('no consent change lifts a provider suppression', async () => {
      const s = await sent('strict');
      await receive([event(s, 'bounce', { type: 'bounce' })]);
      const change = async (operation: string) => { const row = await consentOf(s.email);
        await api('post', 'consents').send({ email: s.email, operation, source: 'OTHER', evidence: 'Synthetic attempt', updatedAt: row!.updatedAt.toISOString() }).expect(200); };
      await change('RELEASE'); await change('GRANT');
      expect((await consentOf(s.email))!.status).toBe('GRANTED');
      expect(await outcome(s)).toBe('SUPPRESSED');
      f.settings({ MARKETING_SENDGRID_ACCOUNT_ID: f.account });
      const next = await f.draft({ audienceId: s.row.audience!.id });
      expect((await f.prepare(next)).recipients).toBe(0);
    });
    test('an older or repeated event does not replace a newer decision', async () => {
      const s = await sent('newer');
      const t = now();
      const complaint = event(s, 'spamreport', { timestamp: t });
      await receive([complaint]);
      await receive([event(s, 'unsubscribe', { timestamp: t - 50 })]);
      expect(await block(s.email)).toMatchObject({ reason: 'SPAM_COMPLAINT', occurredAt: new Date(t * 1000) });
      const row = await consentOf(s.email);
      await api('post', 'consents').send({ email: s.email, operation: 'RELEASE', source: 'OTHER', evidence: 'Synthetic release', updatedAt: row!.updatedAt.toISOString() }).expect(200);
      const released = await consentOf(s.email);
      expect(await receive([complaint])).toEqual({ applied: 0, duplicate: 1, ignored: 0 });
      await receive([event(s, 'bounce', { type: 'bounce', timestamp: t - 40 })]);
      expect(await consentOf(s.email)).toEqual(released);
      expect(await block(s.email)).toMatchObject({ reason: 'SPAM_COMPLAINT' });
    });
    test('event, delivery, suppression and consent are saved together or not at all', async () => {
      const s = await sent('atomic');
      await prisma.$executeRawUnsafe(`CREATE FUNCTION test_refuse_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."entityId" = '${s.delivery.id}' THEN RAISE EXCEPTION 'test'; END IF; RETURN NEW; END $$`);
      await prisma.$executeRawUnsafe('CREATE TRIGGER test_refuse_audit BEFORE INSERT ON "MarketingAuditLog" FOR EACH ROW EXECUTE FUNCTION test_refuse_audit()');
      const events = [event(s, 'bounce', { type: 'bounce' })];
      try {
        const res = await post(events).expect(500);
        expect(res.text).not.toMatch(/test_refuse|prisma|at /i);
      } finally { await prisma.$executeRawUnsafe('DROP TRIGGER test_refuse_audit ON "MarketingAuditLog"'); await prisma.$executeRawUnsafe('DROP FUNCTION test_refuse_audit()'); }
      expect(await prisma.marketingProviderEvent.count({ where: { deliveryId: s.delivery.id } })).toBe(0);
      expect(await block(s.email)).toBeNull();
      expect((await consentOf(s.email))!.status).toBe('GRANTED');
      expect((await state(s)).status).toBe('PROVIDER_ACCEPTED');
      // The provider's repeat then succeeds.
      expect(await receive(events)).toEqual({ applied: 1, duplicate: 0, ignored: 0 });
    });
    test('the database refuses mismatched owners and accounts', async () => {
      const s = await sent('integrity');
      const row = { provider: 'SENDGRID', accountKey: f.account, eventKey: 'a'.repeat(64), scopeId: f.foreignScope, deliveryId: s.delivery.id, type: 'BOUNCED', occurredAt: new Date() };
      await expect(prisma.marketingProviderEvent.create({ data: row })).rejects.toThrow();
      await expect(prisma.marketingProviderEvent.create({ data: { ...row, scopeId: f.scopeId, type: 'OTHER' } })).rejects.toThrow();
      const ok = await prisma.marketingProviderEvent.create({ data: { ...row, scopeId: f.scopeId } });
      await expect(prisma.marketingProviderSuppression.create({ data: { provider: 'SENDGRID', accountKey: other, email: s.email, reason: 'HARD_BOUNCE', sourceEventId: ok.id, occurredAt: new Date() } })).rejects.toThrow();
      await expect(prisma.marketingDelivery.delete({ where: { id: s.delivery.id } })).rejects.toThrow();
    });
  });
});

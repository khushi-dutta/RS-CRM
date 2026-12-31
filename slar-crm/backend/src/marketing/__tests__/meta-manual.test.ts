import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { requestLog } from '../../middlewares/logger';
import { apiLimiter } from '../../middlewares/rateLimiter';
import { app } from '../../index';
import { prisma } from '../../lib/clients';
import { generateAccessToken } from '../../utils/jwt';
import { logServerError } from '../../utils/server-error';
import { authorized } from '../services/access';
import { decide } from '../services/approvals';
import { createPost, getPost, submitPost } from '../services/social-posts';
import { required } from '../services/social-provider';
import { emailFixture } from './email-fixture';
import { jpegFile, liveSocial } from './social-files';

const objects = new Map<string, Buffer>();
jest.mock('../../utils/s3', () => ({
  ...jest.requireActual('../../utils/s3'),
  uploadBufferToS3: jest.fn(async (data: Buffer, key: string) => { objects.set(key, data); }),
  signedFileUrl: jest.fn(async (key: string) => 'https://storage.example.invalid/' + key + '?signature=FIXTURE_MEDIA_SECRET'),
  signedMarketingImage: jest.fn(async (key: string) => 'https://media.example.invalid/' + key + '?signature=FIXTURE_MEDIA_SECRET'),
}));

const f = emailFixture();
jest.setTimeout(30000);
const as = <T>(actor: typeof f.admin, work: Parameters<typeof authorized<T>>[2]) => authorized(actor, 'MARKETING_MANAGE', work);
const permissions = [...new Set([...required.FACEBOOK, ...required.INSTAGRAM])];
const facebookId = '1800231000077';
const instagramId = '1790231000088';
const pageToken = 'FIXTURE_PAGE_TOKEN_abc0123456789';
const oauthCode = 'FIXTURE_OAUTH_CODE_abcdef';
const storageHost = 'storage.example.invalid';
const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
type Call = { endpoint: string; method: string; fields: URLSearchParams; auth: string | null };

db('Manual Meta pilot through authenticated HTTP routes and stubbed transport', () => {
  let config: Record<string, unknown>;
  let calls: Call[];
  let redirect: string;
  let clock: number;
  let inspect: Record<string, unknown>;
  let state: string;
  let publishStatus: number;
  let publishBody: Record<string, unknown>;
  let stopBeforeWrite: (() => Promise<void>) | undefined;
  let noAnswer: boolean;
  let counter = 0;
  let fetchSpy: jest.SpyInstance;
  const graphWrites = () => calls.filter(({ method }) => method === 'POST');
  const scope = { scopeId: f.scopeId };
  const api = (method: 'get'|'post', path: string, actor = f.admin, requestedScope = f.scopeId) =>
    request(app)[method]('/api/marketing/' + path).set('Authorization', 'Bearer ' + generateAccessToken(actor))
      .set('X-Forwarded-For', '10.211.' + (counter >> 8) + '.' + (counter++ & 255)).query({ scopeId: requestedScope });
  const putConfig = (extra: Record<string, string> = {}) => f.settings({
    ...liveSocial(), MARKETING_META_LIVE_ENABLED: 'true', MARKETING_META_MANUAL_PUBLISH_ENABLED: 'true',
    MARKETING_META_PILOT: JSON.stringify(config),
    ...extra,
  });
  const starts = (ms: number) => new Date(ms).toISOString();
  beforeAll(f.start);
  beforeEach(async () => {
    // Each case reuses the same fixture users with an independent request budget.
    for (const actor of [f.admin, f.reviewer, f.foreign]) apiLimiter.resetKey('user:' + actor.id);
    await prisma.marketingDelivery.deleteMany({ where: scope });
    await prisma.marketingAutomationControl.deleteMany({ where: scope });
    clock = Date.now();
    config = { ...scope, accountManagers: [f.admin.id], publishers: [f.admin.id], startsAt: starts(clock - 500),
      endsAt: starts(clock + 600000), maxPublications: 3, destinations: [
        { platform: 'FACEBOOK', id: facebookId, format: 'TEXT' }, { platform: 'FACEBOOK', id: facebookId, format: 'IMAGE' },
        { platform: 'INSTAGRAM', id: instagramId, format: 'IMAGE' },
      ] };
    putConfig();
    calls = [];
    redirect = process.env.MARKETING_META_REDIRECT_URI!;
    inspect = { app_id: process.env.MARKETING_META_APP_ID, is_valid: true, user_id: '15091', scopes: permissions };
    state = 'FINISHED';
    publishStatus = 200;
    publishBody = { id: facebookId + '_441', post_id: facebookId + '_442' };
    stopBeforeWrite = undefined;
    noAnswer = false;
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === storageHost) {
        const bytes = objects.get(url.pathname.slice(1));
        return bytes ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 });
      }
      if (url.hostname !== 'graph.facebook.com' || !url.pathname.startsWith('/v27.0/'))
        throw new Error('Unexpected non-fixture request');
      const endpoint = url.pathname.slice('/v27.0/'.length);
      const method = init?.method ?? 'GET';
      const fields = method === 'POST' ? init?.body as URLSearchParams : url.searchParams;
      calls.push({ endpoint, method, fields, auth: new Headers(init?.headers).get('authorization') });
      if (endpoint === 'oauth/access_token') return Response.json({ access_token: 'FIXTURE_USER_TOKEN_abc0123456789' });
      if (endpoint === 'debug_token') {
        if (fields.get('input_token') === pageToken && stopBeforeWrite) {
          const stop = stopBeforeWrite;
          stopBeforeWrite = undefined;
          await stop();
        }
        return Response.json({ data: inspect });
      }
      if (endpoint === 'me/accounts') return Response.json({ data: [
        { id: facebookId, name: 'Approved fixture page', tasks: ['CREATE_CONTENT'], access_token: pageToken,
          instagram_business_account: { id: instagramId, username: 'approved_fixture' } },
        { id: '1800231000999', name: 'Outside pilot', tasks: ['CREATE_CONTENT'], access_token: pageToken },
      ] });
      if (endpoint === instagramId + '/media') return Response.json({ id: '1823451' });
      if (endpoint === '1823451') return Response.json({ status_code: state });
      if (endpoint === instagramId + '/media_publish' || endpoint === facebookId + '/feed' || endpoint === facebookId + '/photos') {
        if (noAnswer) throw new Error('FIXTURE_TRANSPORT_SECRET');
        const body = endpoint.endsWith('/media_publish') && publishStatus === 200 ? { id: '180013845' } : publishBody;
        return Response.json(body, { status: publishStatus });
      }
      throw new Error('Unexpected fixture Graph request');
    });
  });
  afterEach(() => { fetchSpy.mockRestore(); jest.restoreAllMocks(); });
  afterAll(async () => {
    await prisma.marketingDelivery.deleteMany({ where: scope });
    await prisma.marketingApproval.deleteMany({ where: scope });
    await prisma.marketingContent.deleteMany({ where: scope });
    await prisma.marketingSocialCredential.deleteMany({ where: scope });
    await prisma.marketingSocialAccount.deleteMany({ where: scope });
    await prisma.marketingOAuthAttempt.deleteMany({ where: scope });
    await prisma.marketingMedia.deleteMany({ where: scope });
    await prisma.marketingAutomationControl.deleteMany({ where: scope });
    await prisma.notification.deleteMany({ where: { userId: { in: [f.admin.id, f.reviewer.id, f.foreign.id, f.foreignReviewer.id, f.staff.id] } } });
    await f.stop();
  });

  async function begin() {
    const { body } = await api('post', 'social/accounts/connect').send({}).expect(201);
    return new URL(body.data.authorizationUrl, 'https://app.example.invalid').searchParams;
  }

  async function accounts() {
    const query = await begin();
    expect(query.get('redirect_uri')).toBe(redirect);
    const { body } = await api('post', 'social/accounts/callback').send({ state: query.get('state'), code: oauthCode }).expect(200);
    expect(body.data.accounts.map((account: { providerAccountId: string }) => account.providerAccountId)).toEqual([facebookId, instagramId]);
    expect(JSON.stringify(body)).not.toContain(pageToken);
    const { body: { data } } = await api('post', 'social/accounts').send({
      attemptId: body.data.attemptId, accounts: body.data.accounts.map(({ platform, providerAccountId }: { platform: string; providerAccountId: string }) => ({ platform, providerAccountId })),
    }).expect(201);
    return { facebook: data.items[0].id as string, instagram: data.items[1].id as string };
  }

  async function draft(accountId: string, image = false, platform: 'FACEBOOK'|'INSTAGRAM' = 'FACEBOOK', promotionId?: string) {
    const mediaId = image ? (await api('post', 'social/media').attach('image', jpegFile(1080, 1080, { extra: [[0xdb, randomBytes(65)]] }), {
      filename: 'fixture.jpg', contentType: 'image/jpeg',
    }).expect(201)).body.data.id as string : null;
    return as(f.admin, ctx => createPost(ctx, {
      name: 'Pilot ' + randomUUID(), caption: 'Synthetic approved solar caption', language: 'en', accountId, platform, mediaId, promotionId,
    }));
  }

  async function approve(row: Awaited<ReturnType<typeof draft>>) {
    const submitted = await as(f.admin, ctx => submitPost(ctx, row.id, f.v(row)));
    await as(f.reviewer, async ctx => {
      await decide(ctx, submitted.approvals.campaign!.id, { revision: submitted.revision, action: 'approve' });
      await decide(ctx, submitted.approvals.content!.id, { revision: submitted.content.revision, action: 'approve' });
    });
    return as(f.admin, ctx => getPost(ctx, row.id));
  }
  const payload = (row: Awaited<ReturnType<typeof draft>>) => ({ ...f.v(row), contentId: row.content.id,
    contentRevision: row.content.revision, accountId: row.account!.id, mediaId: row.media?.id ?? null, confirmed: true });
  const publish = (row: Awaited<ReturnType<typeof draft>>, extra = {}) => api('post', 'social/posts/' + row.id + '/manual').send({ ...payload(row), ...extra });
  const ready = (row: Awaited<ReturnType<typeof draft>>) => api('get', 'social/posts/' + row.id + '/manual');

  test.each([
    ['dedicated flag', { MARKETING_META_MANUAL_PUBLISH_ENABLED: 'false' }, 503],
    ['global flag', { MARKETING_ENABLED: 'false' }, 503],
    ['social flag', { MARKETING_SOCIAL_ENABLED: 'false' }, 503],
    ['dry-run flag', { MARKETING_DRY_RUN: 'true' }, 503],
    ['missing config', { MARKETING_META_PILOT: '' }, 503],
    ['invalid config', { MARKETING_META_PILOT: '{"scopeId":"company"}' }, 503],
  ])('fails closed with %s', async (_title, extra, status) => {
    putConfig(extra);
    const id = randomUUID();
    await api('post', 'social/posts/' + id + '/manual').send({
      contentId: id, accountId: id, revision: 1, contentRevision: 1, updatedAt: new Date().toISOString(), confirmed: true, mediaId: null,
    }).expect(status);
    expect(calls).toEqual([]);
  });

  test('keeps real OAuth one-use, actor and scope bound, with allowed discovery and encrypted credentials', async () => {
    config.accountManagers = [f.admin.id, f.reviewer.id];
    putConfig();
    const query = await begin();
    const answer = { state: query.get('state'), code: oauthCode };
    await api('post', 'social/accounts/callback', f.reviewer).send(answer).expect(400);
    await api('post', 'social/accounts/callback', f.foreign, f.foreignScope).send(answer).expect(503);
    expect(calls).toEqual([]);
    const { body } = await api('post', 'social/accounts/callback').send(answer).expect(200);
    await api('post', 'social/accounts/callback').send(answer).expect(400);
    await api('post', 'social/accounts').send({ attemptId: body.data.attemptId, accounts: [{ platform: 'FACEBOOK', providerAccountId: '1800231000999' }] }).expect(404);
    const connected = await api('post', 'social/accounts').send({ attemptId: body.data.attemptId, accounts: [{ platform: 'FACEBOOK', providerAccountId: facebookId }] }).expect(201);
    const stored = await prisma.marketingSocialCredential.findFirstOrThrow({ where: { socialAccountId: connected.body.data.items[0].id } });
    expect(Buffer.from(stored.ciphertext).includes(Buffer.from(pageToken))).toBe(false);
    expect(JSON.stringify(connected.body)).not.toContain(pageToken);
  });

  test('requires a scoped publisher, independent approval and exact content and destination', async () => {
    const { facebook, instagram } = await accounts();
    const row = await draft(facebook);
    await publish(row).expect(409);
    const submitted = await as(f.admin, ctx => submitPost(ctx, row.id, f.v(row)));
    await expect(as(f.admin, ctx => decide(ctx, submitted.approvals.campaign!.id, { revision: submitted.revision, action: 'approve' })))
      .rejects.toMatchObject({ statusCode: 403 });
    await publish(submitted).expect(409);
    const exact = await approve(await draft(facebook));
    await api('post', 'social/posts/' + exact.id + '/manual', f.reviewer).send(payload(exact)).expect(403);
    await api('post', 'social/posts/' + exact.id + '/manual', f.admin, f.foreignScope).send(payload(exact)).expect(403);
    await publish(exact, { accountId: instagram }).expect(409);
    await publish(exact, { contentRevision: 2 }).expect(409);
    await publish(exact, { confirmed: false }).expect(400);
    config.destinations = [{ platform: 'INSTAGRAM', id: instagramId, format: 'IMAGE' }];
    putConfig();
    expect((await ready(exact).expect(200)).body.data.reason).toBe('PILOT_DESTINATION_DENIED');
    await publish(exact).expect(403);
    expect(graphWrites()).toEqual([]);
  });

  test.each(['unset', 'false'])('allows connection with publication %s and blocks all provider writes', async setting => {
    if (setting === 'unset') delete process.env.MARKETING_META_MANUAL_PUBLISH_ENABLED;
    else putConfig({ MARKETING_META_MANUAL_PUBLISH_ENABLED: setting });
    const { body } = await api('get', 'social/configuration').expect(200);
    expect(body.data).toMatchObject({ canConnectMeta: true, liveAvailable: false, liveState: 'DISABLED' });
    const { facebook, instagram } = await accounts();
    const text = await approve(await draft(facebook));
    const image = await approve(await draft(instagram, true, 'INSTAGRAM'));
    for (const post of [text, image]) {
      expect((await ready(post).expect(200)).body.data).toMatchObject({ eligible: false, reason: 'DISABLED' });
      await publish(post).expect(503);
    }
    expect(await prisma.marketingDelivery.count({ where: { ...scope, mode: 'LIVE' } })).toBe(0);
    expect(graphWrites()).toEqual([]);
  });

  test('allows publishing with an existing account while new connections are disabled', async () => {
    const { facebook } = await accounts();
    const post = await approve(await draft(facebook));
    putConfig({ MARKETING_META_LIVE_ENABLED: 'false' });
    const { body } = await api('get', 'social/configuration').expect(200);
    expect(body.data).toMatchObject({ canConnectMeta: false, liveAvailable: true });
    await api('post', 'social/accounts/connect').send({}).expect(503);
    await publish(post).expect(200);
    expect(graphWrites().map(({ endpoint }) => endpoint)).toEqual([facebookId + '/feed']);
  });

  test('rejects synthetic and expired accounts before contacting the provider', async () => {
    putConfig({ MARKETING_DRY_RUN: 'true' });
    const q = await begin();
    const attempt = await api('post', 'social/accounts/callback').send({ state: q.get('state'), code: q.get('code') }).expect(200);
    const pick = attempt.body.data.accounts.find((value: { platform: string; missing: string[] }) => value.platform === 'FACEBOOK' && !value.missing.length);
    const synthetic = await api('post', 'social/accounts').send({ attemptId: attempt.body.data.attemptId,
      accounts: [{ platform: pick.platform, providerAccountId: pick.providerAccountId }] }).expect(201);
    const row = await approve(await draft(synthetic.body.data.items[0].id));
    const { body: simulation } = await api('post', 'social/posts/' + row.id + '/dry-run').send(f.v(row)).expect(200);
    expect(simulation.data.simulated).toBe(true);
    putConfig();
    await publish(row).expect(409);
    const { facebook } = await accounts();
    const expired = await approve(await draft(facebook));
    await prisma.marketingSocialAccount.update({ where: { id: facebook }, data: { tokenExpiresAt: new Date(1) } });
    await publish(expired).expect(409);
    expect(graphWrites()).toEqual([]);
  });

  test('publishes the approved Facebook text once across concurrent requests and a repeated submit', async () => {
    const { facebook } = await accounts();
    const post = await approve(await draft(facebook));
    expect((await ready(post).expect(200)).body.data.eligible).toBe(true);
    await Promise.all([publish(post), publish(post), publish(post), publish(post)]);
    const repeated = await publish(post).expect(200);
    expect(repeated.body.data.live.state).toBe('PUBLISHED');
    expect(graphWrites()).toHaveLength(1);
    const [feed] = graphWrites();
    expect(feed.endpoint).toBe(facebookId + '/feed');
    expect(feed.fields.get('message')).toBe(post.content.caption);
    expect(feed.auth).toBe('Bearer ' + pageToken);
    expect(await prisma.marketingDelivery.count({ where: { campaignId: post.id, mode: 'LIVE' } })).toBe(1);
  });

  test('binds a single image to the Facebook post and refuses content whose stored bytes changed', async () => {
    const { facebook } = await accounts();
    const post = await approve(await draft(facebook, true));
    await publish(post).expect(200);
    expect(graphWrites()).toHaveLength(1);
    expect(graphWrites()[0].endpoint).toBe(facebookId + '/photos');
    expect(graphWrites()[0].fields.get('url')).toMatch(/^https:\/\/media\.example\.invalid\/marketing-media\//);
    const bad = await approve(await draft(facebook, true));
    const media = await prisma.marketingMedia.findUniqueOrThrow({ where: { id: bad.media!.id } });
    objects.set(media.objectKey, Buffer.from('changed'));
    const refused = await publish(bad).expect(200);
    expect(refused.body.data.live).toMatchObject({ state: 'FAILED', code: 'STORAGE_UNAVAILABLE' });
    expect(graphWrites()).toHaveLength(1);
  });

  test.each([[429, 'RATE_LIMITED'], [400, 'INVALID_CONTENT'], [500, 'PROVIDER_ERROR']] as const)('preserves provider HTTP %i outcome and never retries the same publication', async (status, code) => {
    const { facebook } = await accounts();
    const post = await approve(await draft(facebook));
    publishStatus = status;
    publishBody = { error: { code: status === 429 ? 4 : status === 400 ? 100 : 2, message: 'FIXTURE_RESPONSE_SECRET' } };
    expect((await publish(post).expect(200)).body.data.live).toMatchObject({ state: status === 500 ? 'UNCERTAIN' : 'FAILED', code });
    await publish(post).expect(status === 500 ? 409 : 200);
    expect(graphWrites()).toHaveLength(1);
  });

  test('checks Meta token permissions, token expiry and persisted stop at the provider boundary', async () => {
    const { facebook } = await accounts();
    const unauthorized = await approve(await draft(facebook));
    inspect.scopes = ['pages_show_list'];
    expect((await publish(unauthorized).expect(200)).body.data.live.code).toBe('MISSING_PERMISSIONS');
    inspect.scopes = permissions;
    const revoked = await approve(await draft(facebook));
    inspect.data_access_expires_at = Math.floor(clock / 1000) - 60;
    expect((await publish(revoked).expect(200)).body.data.live.code).toBe('INVALID_AUTHORIZATION');
    delete inspect.data_access_expires_at;
    await accounts();
    const interrupted = await approve(await draft(facebook));
    stopBeforeWrite = async () => { await api('post', 'schedules/stop').send({ reason: 'Synthetic race check' }).expect(200); };
    expect((await publish(interrupted).expect(200)).body.data.live).toMatchObject({ state: 'FAILED', code: 'STOPPED' });
    await publish(interrupted).expect(409);
    expect(graphWrites()).toEqual([]);
  });

  test('takes only one publication slot when separate campaigns compete for a cap of one', async () => {
    const { facebook } = await accounts();
    const first = await approve(await draft(facebook));
    const second = await approve(await draft(facebook));
    config.maxPublications = 1;
    putConfig();
    await Promise.all([publish(first), publish(second)]);
    expect(await prisma.marketingDelivery.count({ where: { ...scope, mode: 'LIVE' } })).toBe(1);
    expect(graphWrites()).toHaveLength(1);
  });

  test('continues a durable Instagram container and reconciles an unclear publish without repeating it', async () => {
    const { instagram } = await accounts();
    const post = await approve(await draft(instagram, true, 'INSTAGRAM'));
    state = 'IN_PROGRESS';
    const prepared = await publish(post).expect(200);
    expect(prepared.body.data.live.prepared).toBe(true);
    expect(graphWrites().map(x => x.endpoint)).toEqual([instagramId + '/media']);
    expect(graphWrites()[0].fields.get('image_url')).toContain('media.example.invalid');
    const previousWindow = config.startsAt;
    const reservation = await prisma.marketingDelivery.findFirstOrThrow({ where: { campaignId: post.id } });
    config.startsAt = new Date(reservation.createdAt.getTime() + 1).toISOString();
    putConfig();
    await publish(post).expect(409);
    expect(graphWrites()).toHaveLength(1);
    config.startsAt = previousWindow;
    putConfig();
    state = 'FINISHED';
    noAnswer = true;
    const failed = await publish(post).expect(200);
    expect(failed.body.data.live.state).toBe('UNCERTAIN');
    expect(graphWrites().map(x => x.endpoint)).toEqual([instagramId + '/media', instagramId + '/media_publish']);
    expect(graphWrites()[1].fields.get('creation_id')).toBe('1823451');
    await publish(post).expect(409);
    putConfig({ MARKETING_META_MANUAL_PUBLISH_ENABLED: 'false' });
    expect((await ready(post).expect(200)).body.data.canReconcile).toBe(true);
    const reconcile = () => api('post', 'social/posts/' + post.id + '/manual/reconcile').send({});
    expect((await reconcile().expect(200)).body.data.live.state).toBe('UNCERTAIN');
    state = 'PUBLISHED';
    expect((await reconcile().expect(200)).body.data.live.state).toBe('PUBLISHED');
    await reconcile().expect(200);
    expect(graphWrites()).toHaveLength(2);
    expect(await prisma.marketingDelivery.findFirst({ where: { campaignId: post.id } })).toMatchObject({ providerId: null });
    expect(await prisma.marketingSchedule.count({ where: { ...scope, mode: 'LIVE' } })).toBe(0);
  });


  test('refuses an expired promotion and keeps email and AI live routes unavailable', async () => {
    const { facebook } = await accounts();
    const promotion = await prisma.marketingPromotion.create({ data: {
      ...scope, name: 'Synthetic offer', createdBy: f.admin.id, discountType: 'PERCENTAGE', discountValue: 5,
      startsAt: new Date(clock - 120000), expiresAt: new Date(Date.now() + 4500), status: 'APPROVED',
    } });
    await prisma.marketingApproval.create({ data: { ...scope, promotionId: promotion.id, revision: promotion.revision,
      submittedBy: f.admin.id, reviewerId: f.reviewer.id, status: 'APPROVED', submittedAt: new Date(clock - 1000), reviewedAt: new Date() } });
    const row = await approve(await draft(facebook, false, 'FACEBOOK', promotion.id));
    await new Promise(resolve => setTimeout(resolve, Math.max(0, promotion.expiresAt.getTime() - Date.now() + 20)));
    expect((await publish(row).expect(409)).body.error.code).toBe('PROMOTION_EXPIRED');
    const { body } = await request(app).get('/api/marketing/capabilities')
      .set('Authorization', 'Bearer ' + generateAccessToken(f.admin)).expect(200);
    expect(body.data.available).toEqual({ email: false, social: false, ai: false });
    expect(graphWrites()).toEqual([]);
  });

  test('keeps OAuth, unsubscribe and provider markers out of request and error logs', async () => {
    const info = jest.spyOn(requestLog, 'info').mockReturnValue(requestLog);
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const query = await begin();
    await api('post', 'social/accounts/callback').query({ stateMarker: 'FIXTURE_QUERY_SECRET', code: oauthCode })
      .send({ state: query.get('state'), code: oauthCode }).expect(400);
    await request(app).get('/api/marketing/public/unsubscribe/FIXTURE_UNSUBSCRIBE_SECRET')
      .set('Authorization', 'Bearer FIXTURE_HEADER_SECRET');
    logServerError({ message: 'FIXTURE_RESPONSE_SECRET', config: { url: 'https://example.invalid/?access_token=' + pageToken } });
    const logs = JSON.stringify([info.mock.calls, errors.mock.calls]);
    expect(logs).toContain('/public/unsubscribe/:token');
    for (const marker of [oauthCode, query.get('state'), 'FIXTURE_QUERY_SECRET', 'FIXTURE_UNSUBSCRIBE_SECRET',
      'FIXTURE_HEADER_SECRET', 'FIXTURE_MEDIA_SECRET', 'FIXTURE_RESPONSE_SECRET', pageToken]) expect(logs).not.toContain(marker);
  });
});

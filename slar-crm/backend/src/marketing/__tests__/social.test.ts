import { createHash, createHmac, randomBytes, randomUUID } from 'crypto';
import request from 'supertest';
import { app } from '../../index';
import { prisma } from '../../lib/clients';
import { generateAccessToken } from '../../utils/jwt';
import { authorized } from '../services/access';
import { decide } from '../services/approvals';
import type { Run } from '../services/emails';
import { connectAccounts, finishSignIn, refPrefix, rotateCredentials, startConnection } from '../services/social-accounts';
import { cancelPost, createPost, getPost, submitPost } from '../services/social-posts';
import { Container, ContainerState, Grant, MockSocialProvider, Published, required, SocialProvider } from '../services/social-provider';
import { advance, dryRunPost, reconcile, startPublication } from '../services/social-publishing';
import { emailFixture } from './email-fixture';
import { jpegFile, liveSocial, pngFile } from './social-files';

const files = new Map<string, Buffer>();
let storageDown = false;
jest.mock('../../utils/s3', () => ({ ...jest.requireActual('../../utils/s3'),
  uploadBufferToS3: jest.fn(async (data: Buffer, key: string) => { if (storageDown) throw new Error('down'); files.set(key, data); return key; }),
  signedFileUrl: jest.fn(async (key: string) => files.has(key) ? 'data:application/octet-stream;base64,' + files.get(key)!.toString('base64') : null) }));

const f = emailFixture();
jest.setTimeout(20000);
const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const keys = 'old:' + randomBytes(32).toString('base64');

db('Social media', () => {
  // Each request gets its own address, so the many short requests here do not meet the real rate limit.
  let caller = 0;
  const api = (method: 'get'|'post'|'patch', path: string, user = f.admin) => request(app)[method]('/api/marketing/social/' + path).set('X-Forwarded-For', '10.9.' + (caller >> 8) + '.' + (caller++ & 255))
    .set('Authorization', 'Bearer ' + generateAccessToken(user)).query({ scopeId: 'dealer:' + user.dealerId });
  const mock = (extra = {}) => f.settings({ MARKETING_SOCIAL_ENABLED: 'true', MARKETING_SOCIAL_ENCRYPTION_KEYS: keys, ...extra });
  const live = () => f.settings({ ...liveSocial(), MARKETING_SOCIAL_ENCRYPTION_KEYS: keys });
  const run = (user = f.admin): Run => work => authorized(user, 'MARKETING_MANAGE', work);
  // No role holds these two permissions. Only a test can add them, to reach the live rules with a mocked provider.
  const trusted = (user = f.admin): Run => work => run(user)(ctx => work({ ...ctx, permissions: [...ctx.permissions, 'MARKETING_PUBLISH', 'MARKETING_MANAGE_ACCOUNTS'] }));
  const codeOf = (work: Promise<unknown>) => work.then(() => 'none', e => e.code as string);
  const where = { scopeId: { in: [f.scopeId, f.foreignScope] } };

  beforeAll(f.start, 30000);
  beforeEach(() => { mock(); storageDown = false; });
  afterAll(async () => {
    await prisma.marketingDelivery.deleteMany({ where });
    await prisma.marketingApproval.deleteMany({ where });
    await prisma.marketingContent.deleteMany({ where });
    await prisma.marketingSocialCredential.deleteMany({ where });
    await prisma.marketingSocialAccount.deleteMany({ where });
    await prisma.marketingMedia.deleteMany({ where });
    await prisma.marketingOAuthAttempt.deleteMany({ where });
    await f.stop();
  }, 30000);

  const begin = async (user = f.admin) => new URL((await run(user)(ctx => startConnection(ctx, {}))).authorizationUrl, 'https://x.invalid').searchParams;
  const signIn = async (user = f.admin) => { const q = await begin(user); return finishSignIn(run(user), { state: q.get('state'), code: q.get('code') }); };
  const connect = async (user = f.admin, platforms = ['FACEBOOK','INSTAGRAM']) => {
    const attempt = await signIn(user);
    const accounts = attempt.accounts.filter(a => !a.missing.length && platforms.includes(a.platform)).map(({ platform, providerAccountId }) => ({ platform, providerAccountId }));
    const { items } = await run(user)(ctx => connectAccounts(ctx, { attemptId: attempt.attemptId, accounts }));
    return Object.fromEntries(items.map(i => [i.platform, i.id])) as Record<'FACEBOOK'|'INSTAGRAM', string>;
  };
  const media = async (user = f.admin, width = 1080, height = 1080) => (await api('post', 'media', user).attach('image', jpegFile(width, height, { extra: [[0xdb, randomBytes(65)]] }), { filename: 'panel.jpg', contentType: 'image/jpeg' }).expect(201)).body.data.id as string;
  const fields = (more: object = {}) => ({ name: 'Post ' + randomUUID().slice(0, 8), platform: 'FACEBOOK', language: 'en', caption: 'Solar for your roof', ...more });
  const draft = (more: object = {}, user = f.admin) => run(user)(ctx => createPost(ctx, fields(more)));
  type Post = Awaited<ReturnType<typeof draft>>;
  const submit = (row: Post, user = f.admin) => run(user)(ctx => submitPost(ctx, row.id, f.v(row)));
  const approve = async (row: Post, by = f.reviewer) => {
    await run(by)(ctx => decide(ctx, row.approvals.campaign!.id, { revision: row.revision, action: 'approve' }));
    await run(by)(ctx => decide(ctx, row.approvals.content!.id, { revision: row.content.revision, action: 'approve' }));
    return run(by)(ctx => getPost(ctx, row.id));
  };
  const approved = async (more: object = {}, user = f.admin, by = f.reviewer) => approve(await submit(await draft(more, user), user), by);
  const dry = (row: Post, simulate = 'SUCCESS', user = f.admin) => dryRunPost(run(user), row.id, { ...f.v(row), simulate });
  const event = (status: 'DRAFT'|'VERIFIED', user = f.admin) => prisma.marketingEvent.create({ data: { scopeId: 'dealer:' + user.dealerId, createdBy: user.id, name: 'Diwali ' + randomUUID().slice(0, 6),
    category: 'FESTIVAL', year: 2027, eventDate: new Date('2027-10-29'), status, dateSource: 'Test' } });
  const offer = async (state: 'APPROVED'|'DRAFT', user = f.admin, by = f.reviewer, expiresAt = new Date(Date.now() + 86400000)) => {
    const row = await prisma.marketingPromotion.create({ data: { scopeId: 'dealer:' + user.dealerId, createdBy: user.id, name: 'Offer', discountType: 'PERCENTAGE', discountValue: 5, startsAt: new Date(Date.now() - 86400000), expiresAt, status: state } });
    if (state === 'APPROVED') await prisma.marketingApproval.create({ data: { scopeId: row.scopeId, promotionId: row.id, revision: 1, submittedBy: user.id, reviewerId: by.id, status: state, reviewedAt: new Date(Date.now() + 5) } });
    return row;
  };
  // A real-looking account from a mocked official sign-in.
  const grantOf = (id: string, platform: 'FACEBOOK'|'INSTAGRAM' = 'FACEBOOK', userId = id + '9'): Grant => ({ userId, expiresAt: null, permissions: [...required.FACEBOOK, ...required.INSTAGRAM],
    accounts: [{ platform, id, name: 'Test account', accountType: 'PAGE', token: 'synthetic-live-token-' + id, missing: [] }] });
  class FakeMeta implements SocialProvider {
    readonly name = 'META';
    calls: string[] = [];
    tokens = new Set<string>();
    constructor(readonly answers: { grant?: Grant; facebook?: () => Published | Promise<Published>; container?: () => Container; state?: () => ContainerState; publish?: () => Published | Promise<Published> } = {}) {}
    private took(step: string, token: string) { this.calls.push(step); this.tokens.add(token); }
    authorizationUrl(state: string) { return 'https://www.facebook.com/x?' + new URLSearchParams({ state }); }
    async authorize() { return this.answers.grant!; }
    async publishFacebook(a: { token: string }) { this.took('FACEBOOK', a.token); return this.answers.facebook!(); }
    async createContainer(a: { token: string }) { this.took('CONTAINER', a.token); return this.answers.container!(); }
    async containerState(a: { token: string }) { this.took('STATUS', a.token); return this.answers.state!(); }
    async publishContainer(a: { token: string }) { this.took('PUBLISH', a.token); return this.answers.publish!(); }
  }
  const number = () => String(Math.floor(1e15 + Math.random() * 8e15));
  const connectReal = async (grant: Grant, user = f.admin) => {
    const meta = new FakeMeta({ grant });
    const { authorizationUrl } = await trusted(user)(ctx => startConnection(ctx, {}, meta));
    const { attemptId } = await finishSignIn(trusted(user), { state: new URL(authorizationUrl).searchParams.get('state'), code: 'any' }, meta);
    const [{ platform, id }] = grant.accounts;
    return (await trusted(user)(ctx => connectAccounts(ctx, { attemptId, accounts: [{ platform, providerAccountId: id }] }, meta))).items[0].id;
  };

  describe('database rules', () => {
    const base = () => ({ scopeId: f.scopeId, platform: 'FACEBOOK' as const, providerAccountId: number(), displayName: 'x', connectedBy: f.admin.id });
    test('protects account identity, ownership and destinations', async () => {
      const refused = (work: Promise<unknown>) => expect(work).rejects.toThrow();
      await refused(prisma.marketingSocialAccount.create({ data: { ...base(), isSynthetic: true } }));
      const plain = await prisma.marketingSocialAccount.create({ data: base() });
      expect(plain).toMatchObject({ isSynthetic: false, accountType: null, status: 'DISCONNECTED' });
      await prisma.marketingSocialAccount.update({ where: { id: plain.id }, data: { status: 'CONNECTED' } });
      const foreign = { ...base(), scopeId: f.foreignScope, connectedBy: f.foreign.id, providerAccountId: plain.providerAccountId };
      await prisma.marketingSocialAccount.create({ data: foreign });
      await refused(prisma.marketingSocialAccount.updateMany({ where: { scopeId: f.foreignScope, providerAccountId: plain.providerAccountId }, data: { status: 'CONNECTED' } }));
      const campaign = await prisma.marketingCampaign.create({ data: { scopeId: f.scopeId, name: 'x', createdBy: f.admin.id } });
      const content = { scopeId: f.scopeId, campaignId: campaign.id, createdBy: f.admin.id, socialAccountId: plain.id };
      await refused(prisma.marketingContent.create({ data: { ...content, channel: 'EMAIL' } }));
      await refused(prisma.marketingContent.create({ data: { ...content, channel: 'INSTAGRAM' } }));
      const { id: contentId } = await prisma.marketingContent.create({ data: { ...content, channel: 'FACEBOOK' } });
      const delivery = { scopeId: f.scopeId, campaignId: campaign.id, contentId, channel: 'FACEBOOK' as const, socialAccountId: plain.id, executionKey: randomUUID() };
      await refused(prisma.marketingDelivery.create({ data: { ...delivery, containerId: 'mock_1', containerExpiresAt: new Date() } }));
      const row = await prisma.marketingDelivery.create({ data: delivery });
      expect(row).toMatchObject({ mode: 'DRY_RUN', containerId: null, publishStartedAt: null });
      await prisma.marketingSocialAccount.update({ where: { id: plain.id }, data: { status: 'DISCONNECTED' } });
      // An account that is or looks synthetic can never have a live delivery.
      const odd = await prisma.marketingSocialAccount.create({ data: { ...base(), providerAccountId: 'mock_' + randomUUID() } });
      const { id: other } = await prisma.marketingContent.create({ data: { ...content, channel: 'FACEBOOK', language: 'hi', socialAccountId: odd.id } });
      await refused(prisma.marketingDelivery.create({ data: { ...delivery, contentId: other, socialAccountId: odd.id, executionKey: randomUUID(), mode: 'LIVE' } }));
    });
    test('requires complete encrypted values and states', async () => {
      const attempt = { scopeId: f.scopeId, userId: f.admin.id, provider: 'MOCK', stateHash: randomBytes(32).toString('hex'), redirectUri: '/x', expiresAt: new Date(Date.now() + 60000) };
      const sealed = { keyId: 'k', nonce: randomBytes(12), authTag: randomBytes(16), ciphertext: randomBytes(5) };
      for (const bad of [{ stateHash: 'plain' }, { provider: 'OTHER' }, { expiresAt: new Date(0) }, { completedAt: new Date() }, { consumedAt: new Date(), keyId: 'k' }, sealed, { ...sealed, consumedAt: new Date(), nonce: randomBytes(8) }])
        await expect(prisma.marketingOAuthAttempt.create({ data: { ...attempt, ...bad } })).rejects.toThrow();
      await prisma.marketingOAuthAttempt.create({ data: { ...attempt, ...sealed, consumedAt: new Date() } });
    });
  });

  describe('accounts and sign-in', () => {
    test('connects synthetic accounts through the full flow without showing a credential', async () => {
      const started = (await api('post', 'accounts/connect').send({}).expect(201)).body.data;
      expect(started).toMatchObject({ provider: 'MOCK' });
      const q = new URL(started.authorizationUrl, 'https://x.invalid').searchParams;
      const stored = await prisma.marketingOAuthAttempt.findUniqueOrThrow({ where: { stateHash: createHash('sha256').update(q.get('state')!).digest('hex') } });
      expect(stored).toMatchObject({ userId: f.admin.id, scopeId: f.scopeId, consumedAt: null });
      const answer = await api('post', 'accounts/callback').send({ state: q.get('state'), code: q.get('code') }).expect(200);
      const { attemptId, accounts } = answer.body.data;
      expect(accounts.map((a: { missing: string[] }) => a.missing)).toEqual([[], [], ['CREATE_CONTENT']]);
      const during = await prisma.marketingOAuthAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      expect(during.ciphertext!.toString('latin1')).not.toContain('mock-token');
      const pick = ({ platform, providerAccountId }: { platform: string; providerAccountId: string }) => ({ platform, providerAccountId });
      await api('post', 'accounts').send({ attemptId, accounts: [pick(accounts[2])] }).expect(409);
      await api('post', 'accounts').send({ attemptId, accounts: [{ platform: 'FACEBOOK', providerAccountId: '12345' }] }).expect(404);
      await api('post', 'accounts').send({ attemptId, accounts: [{ ...pick(accounts[0]), token: 'client-token' }] }).expect(400);
      const done = await api('post', 'accounts').send({ attemptId, accounts: accounts.slice(0, 2).map(pick) }).expect(201);
      expect(done.body.data.items.map((a: { state: string; synthetic: boolean }) => [a.state, a.synthetic])).toEqual([['MOCK_CONNECTED', true], ['MOCK_CONNECTED', true]]);
      await api('post', 'accounts').send({ attemptId, accounts: [pick(accounts[0])] }).expect(400);
      expect(await prisma.marketingOAuthAttempt.findUniqueOrThrow({ where: { id: attemptId } })).toMatchObject({ ciphertext: null, keyId: null });
      const list = await api('get', 'accounts').expect(200);
      for (const text of [answer, done, list].map(r => r.text)) expect(text).not.toMatch(/mock-token|credentialRef|vault:|ciphertext|nonce/);
      const credential = await prisma.marketingSocialCredential.findFirstOrThrow({ where: { scopeId: f.scopeId } });
      expect(credential.ciphertext.toString('latin1')).not.toContain('mock');
      expect((await api('get', 'accounts', f.foreign).expect(200)).body.data.items.filter((a: { synthetic: boolean }) => a.synthetic)).toEqual([]);
      const audit = await prisma.marketingAuditLog.findMany({ where: { scopeId: f.scopeId, action: { startsWith: 'SOCIAL_' } } });
      expect(audit.map(a => a.action)).toEqual(expect.arrayContaining(['SOCIAL_CONNECTION_STARTED','SOCIAL_MOCK_ACCOUNT_CONNECTED']));
      expect(JSON.stringify(audit)).not.toMatch(/token|vault|page/);
    });
    test('uses each state once, for its own person, scope and time', async () => {
      const q = await begin();
      const body = { state: q.get('state'), code: q.get('code') };
      for (const user of [f.reviewer, f.foreign]) await api('post', 'accounts/callback', user).send(body).expect(400);
      await api('post', 'accounts/callback').send({ ...body, state: randomBytes(32).toString('base64url') }).expect(400);
      const both = await Promise.all([1, 2, 3].map(() => api('post', 'accounts/callback').send(body)));
      expect(both.filter(r => r.status === 200)).toHaveLength(1);
      const { attemptId, accounts } = both.find(r => r.status === 200)!.body.data;
      await api('post', 'accounts/callback').send(body).expect(400);
      const choice = { attemptId, accounts: [{ platform: 'FACEBOOK', providerAccountId: accounts[0].providerAccountId }] };
      for (const user of [f.reviewer, f.foreign]) await api('post', 'accounts', user).send(choice).expect(400);
      await prisma.marketingOAuthAttempt.update({ where: { id: attemptId }, data: { expiresAt: new Date(Date.now() - 1), createdAt: new Date(Date.now() - 9999) } });
      await api('post', 'accounts').send(choice).expect(400);
      const late = await begin();
      await prisma.marketingOAuthAttempt.updateMany({ where: { scopeId: f.scopeId, consumedAt: null }, data: { expiresAt: new Date(Date.now() - 1), createdAt: new Date(Date.now() - 9999) } });
      await api('post', 'accounts/callback').send({ state: late.get('state'), code: 'mock-code' }).expect(400);
      // The next start removes what an abandoned attempt still held.
      await begin();
      expect(await prisma.marketingOAuthAttempt.count({ where: { id: attemptId, ciphertext: null } })).toBe(1);
    });
    test('ends an attempt when access is refused or the code is wrong', async () => {
      for (const answer of [{ error: 'access_denied' }, { code: 'forged' }]) {
        const state = (await begin()).get('state');
        expect((await api('post', 'accounts/callback').send({ state, ...answer }).expect(403)).body.error.code).toBe('CONNECTION_DENIED');
        await api('post', 'accounts/callback').send({ state, code: 'mock-code' }).expect(400);
      }
    });
    test('stays closed without the switch, a key or permission', async () => {
      const start = async (user = f.admin) => { const r = await api('post', 'accounts/connect', user).send({}); return r.body.error?.code ?? r.status; };
      f.settings({ MARKETING_SOCIAL_ENCRYPTION_KEYS: keys });
      expect(await start()).toBe('SOCIAL_DISABLED');
      f.settings({ MARKETING_SOCIAL_ENABLED: 'true' });
      expect(await start()).toBe('NOT_CONFIGURED');
      f.settings({ MARKETING_SOCIAL_ENABLED: 'true', MARKETING_SOCIAL_ENCRYPTION_KEYS: 'k:short' });
      expect(await start()).toBe('NOT_CONFIGURED');
      mock({ MARKETING_ENABLED: 'false' });
      expect(await start()).toBe('MARKETING_DISABLED');
      mock();
      expect(await start(f.staff)).toBe('PERMISSION_DENIED');
      // Complete real settings are still not enough.
      live();
      expect(await start()).toBe('LIVE_DISABLED');
      expect((await api('get', 'configuration').expect(200)).text).not.toMatch(/0{32}|synthetic-verify/);
      expect((await api('get', 'configuration').expect(200)).body.data).toMatchObject({ dryRun: false, liveAvailable: false, configured: { app: true, redirect: true, encryption: true, webhook: true } });
    });
    test('gives a real account to one owner only, also at the same moment', async () => {
      live();
      const first = grantOf(number());
      await connectReal(first);
      expect(await codeOf(connectReal(first, f.foreign))).toBe('ACCOUNT_IN_USE');
      const id = number();
      const race = await Promise.allSettled([connectReal(grantOf(id)), connectReal(grantOf(id), f.foreign)]);
      expect(race.filter(r => r.status === 'fulfilled')).toHaveLength(1);
      expect(await prisma.marketingSocialAccount.count({ where: { providerAccountId: id, status: 'CONNECTED' } })).toBe(1);
      // A synthetic answer cannot become a real account.
      expect(await codeOf(connectReal(grantOf('mock_x')))).toBe('PROVIDER_FAILED');
    });
    test('disconnects without losing history and connects again', async () => {
      const { FACEBOOK: id } = await connect();
      const row = await approved({ accountId: id });
      expect((await dry(row)).post.dryRun).toMatchObject({ state: 'DRY_RUN_PASSED' });
      const second = await approved({ accountId: id });
      await api('post', 'accounts/' + id + '/disconnect', f.foreign).send({ reason: 'x' }).expect(404);
      await api('post', 'accounts/' + id + '/disconnect').send({}).expect(400);
      expect((await api('post', 'accounts/' + id + '/disconnect').send({ reason: 'Not used' }).expect(200)).body.data).toMatchObject({ state: 'DISCONNECTED' });
      await api('post', 'accounts/' + id + '/disconnect').send({ reason: 'x' }).expect(409);
      expect(await prisma.marketingSocialCredential.count({ where: { socialAccountId: id } })).toBe(0);
      expect(await run()(ctx => getPost(ctx, row.id))).toMatchObject({ stage: 'APPROVED', dryRun: { state: 'DRY_RUN_PASSED' }, account: { id, state: 'DISCONNECTED' } });
      expect(await codeOf(dry(second))).toBe('ACCOUNT_UNAVAILABLE');
      expect((await connect()).FACEBOOK).toBe(id);
      expect((await dry(second)).post.dryRun).toMatchObject({ state: 'DRY_RUN_PASSED' });
    });
    test('does not trust rows without a completed sign-in', async () => {
      const row = await prisma.marketingSocialAccount.create({ data: { scopeId: f.scopeId, platform: 'FACEBOOK', providerAccountId: number(), displayName: 'Old', connectedBy: f.admin.id, status: 'CONNECTED',
        permissions: [...required.FACEBOOK], credentialRef: refPrefix + 'x' } });
      const { items } = (await api('get', 'accounts').expect(200)).body.data;
      expect(items.find((a: { id: string }) => a.id === row.id)).toMatchObject({ state: 'UNVERIFIED', synthetic: false });
      const post = await draft({ accountId: row.id });
      expect(await codeOf(submit(post))).toBe('ACCOUNT_UNAVAILABLE');
    });
    test('changes the encryption key without losing a connection', async () => {
      await connect();
      const next = 'new:' + randomBytes(32).toString('base64');
      mock({ MARKETING_SOCIAL_ENCRYPTION_KEYS: next + ',' + keys });
      const result = await rotateCredentials();
      expect(result.renewed).toBeGreaterThan(0);
      expect(result.remaining).toBe(0);
      expect(await prisma.marketingSocialCredential.count({ where: { ...where, keyId: { not: 'new' } } })).toBe(0);
      expect((await rotateCredentials()).renewed).toBe(0);
      mock({ MARKETING_SOCIAL_ENCRYPTION_KEYS: keys + ',' + next });
      expect((await rotateCredentials()).remaining).toBe(0);
    });
  });

  describe('media', () => {
    const upload = (data: Buffer, name = 'a.jpg', type = 'image/jpeg', user = f.admin) => api('post', 'media', user).attach('image', data, { filename: name, contentType: type });
    test('stores a checked picture once and serves it only to its owner', async () => {
      const file = jpegFile(1080, 1080, { extra: [[0xfe, Buffer.from('private note')]] });
      const send = (user = f.admin) => upload(file, '../..\\evil<script>.jpg', 'image/jpeg', user).field('altText', 'Panels on a roof');
      const one = (await send().expect(201)).body.data;
      expect(one).toMatchObject({ filename: 'evil_script_.jpg', mimeType: 'image/jpeg', width: 1080, height: 1080, altText: 'Panels on a roof', problems: { FACEBOOK: [], INSTAGRAM: [] } });
      expect((await send().expect(201)).body.data.id).toBe(one.id);
      const row = await prisma.marketingMedia.findUniqueOrThrow({ where: { id: one.id } });
      expect(row.objectKey).toMatch(new RegExp('^marketing-media/dealer-' + f.dealerId + '/[0-9a-f]{64}\\.jpg$'));
      expect(files.get(row.objectKey)!.includes('private note')).toBe(false);
      const image = await api('get', 'media/' + one.id + '/image').expect(200);
      expect(image.body.equals(files.get(row.objectKey))).toBe(true);
      expect(image.headers).toMatchObject({ 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
      await api('get', 'media/' + one.id + '/image', f.foreign).expect(404);
      expect((await api('get', 'media', f.foreign).expect(200)).body.data.items.map((m: { id: string }) => m.id)).not.toContain(one.id);
      expect((await send(f.foreign).expect(201)).body.data.id).not.toBe(one.id);
      expect((await api('get', 'media').expect(200)).text).not.toContain('marketing-media');
    });
    test('refuses other files, missing access and unavailable storage', async () => {
      const before = files.size;
      expect((await upload(Buffer.from('%PDF-1.7'), 'a.jpg').expect(400)).body.error.message).toBe('image: UNSUPPORTED');
      expect((await upload(pngFile(20, 20), 'a.jpg').expect(400)).body.error.message).toBe('image: TYPE_MISMATCH');
      expect((await upload(Buffer.concat([jpegFile(10, 10), Buffer.alloc(9 * 1024 * 1024)])).expect(413)).body.error.code).toBe('PAYLOAD_TOO_LARGE');
      expect((await api('post', 'media').field('altText', 'x').expect(400)).body.error.message).toBe('image: REQUIRED');
      expect((await api('post', 'media').send({ url: 'http://169.254.169.254/' }).expect(400)).body.error.code).toBe('INVALID_REQUEST');
      await upload(jpegFile(400, 400)).field('scopeId', 'company').expect(400);
      await upload(jpegFile(400, 400), 'a.jpg', 'image/jpeg', f.staff).expect(403);
      await api('post', 'media').query({ scopeId: f.foreignScope }).attach('image', jpegFile(400, 400), 'a.jpg').expect(res => expect([400, 403]).toContain(res.status));
      storageDown = true;
      expect((await upload(jpegFile(401, 401)).expect(503)).body.error.code).toBe('STORAGE_UNAVAILABLE');
      expect(files.size).toBe(before);
    });
    test('never serves a file outside the media folder', async () => {
      const row = await prisma.marketingMedia.create({ data: { scopeId: f.scopeId, objectKey: 'documents/' + randomUUID(), originalFilename: 'aadhaar.jpg', mimeType: 'image/jpeg', sizeBytes: 5, createdBy: f.admin.id } });
      await api('get', 'media/' + row.id + '/image').expect(404);
      expect(await codeOf(draft({ mediaId: row.id }))).toBe('NOT_FOUND');
    });
  });

  describe('posts and approval', () => {
    test('creates, edits, searches and duplicates drafts', async () => {
      const { FACEBOOK } = await connect();
      const name = 'Find 100% ' + randomUUID().slice(0, 6);
      const row = (await api('post', 'posts').send(fields({ name, accountId: FACEBOOK, hashtags: ['#solar','#सौर'], callToAction: 'Call {{contactNumber}}' })).expect(201)).body.data as Post;
      expect(row).toMatchObject({ stage: 'DRAFT', platform: 'FACEBOOK', account: { id: FACEBOOK, synthetic: true }, dryRun: null, live: null });
      expect((await api('get', 'posts').query({ search: '100%', platform: 'FACEBOOK', stage: 'DRAFT' }).expect(200)).body.data.items.map((p: Post) => p.id)).toContain(row.id);
      expect((await api('get', 'posts').query({ search: name, platform: 'INSTAGRAM' }).expect(200)).body.data.total).toBe(0);
      const changed = (await api('patch', 'posts/' + row.id).send({ ...f.v(row), post: fields({ name, platform: 'INSTAGRAM', language: 'hi', caption: 'नमस्ते सौर' }) }).expect(200)).body.data;
      expect(changed).toMatchObject({ platform: 'INSTAGRAM', revision: 2, account: null, content: { revision: 2, language: 'hi', caption: 'नमस्ते सौर' } });
      expect((await api('patch', 'posts/' + row.id).send({ ...f.v(row), post: fields() }).expect(409)).body.error.code).toBe('STALE_REVISION');
      expect((await api('post', 'posts/' + row.id + '/duplicate').send({ name: 'Copy' }).expect(201)).body.data).toMatchObject({ stage: 'DRAFT', name: 'Copy', content: { caption: 'नमस्ते सौर' } });
      for (const method of ['get','patch'] as const) await api(method, 'posts/' + row.id, f.foreign).send(method === 'patch' ? { ...f.v(changed), post: fields() } : undefined).expect(404);
      await api('get', 'posts', f.staff).expect(403);
      // Email campaigns and posts do not appear in each other's list.
      const mail = await f.draft({});
      await api('get', 'posts/' + mail.id).expect(404);
      await f.api('get', 'emails/' + row.id).expect(404);
    });
    test('refuses unsafe text and records of another owner', async () => {
      const { FACEBOOK, INSTAGRAM } = await connect(f.foreign);
      const refused = async (more: object) => { const r = await api('post', 'posts').send(fields(more)); return r.body.error?.message ?? r.status; };
      expect(await refused({ caption: 'Hi {{{companyName}}}' })).toBe('body: MALFORMED_VARIABLE');
      expect(await refused({ caption: 'Hi {{secret}}' })).toBe('body: UNKNOWN_VARIABLE');
      expect(await refused({ caption: 'Hi {{customerName}}' })).toBe('body: EMAIL_ONLY_VARIABLE');
      expect(await refused({ callToAction: '{{customerName}}' })).toBe('callToAction: EMAIL_ONLY_VARIABLE');
      expect(await refused({ platform: 'INSTAGRAM', caption: 'x'.repeat(2201) })).toBe('body: TOO_LONG');
      expect(await refused({ hashtags: ['no hash'] })).toMatch(/^hashtags/);
      expect(await refused({ mode: 'LIVE' })).toMatch(/INVALID|Invalid/);
      for (const more of [{ accountId: FACEBOOK }, { platform: 'INSTAGRAM', accountId: INSTAGRAM }, { mediaId: await media(f.foreign) }, { eventId: (await event('VERIFIED', f.foreign)).id },
        { promotionId: (await offer('APPROVED', f.foreign, f.foreignReviewer)).id }]) expect(await refused(more)).toBe('Marketing record not found');
      expect(await refused({ promotionId: (await offer('DRAFT')).id })).toBe('Current approval required');
      // A Page cannot be the destination of an Instagram post.
      const own = await connect();
      expect(await refused({ platform: 'INSTAGRAM', accountId: own.FACEBOOK })).toBe('Marketing record not found');
    });
    test('checks everything before a post can be submitted', async () => {
      const { FACEBOOK, INSTAGRAM } = await connect();
      const problem = async (more: object) => submit(await draft(more)).then(() => 'none', e => e.message as string);
      expect(await problem({})).toBe('accountId: REQUIRED');
      expect(await problem({ platform: 'INSTAGRAM', accountId: INSTAGRAM })).toBe('mediaId: REQUIRED');
      expect(await problem({ platform: 'INSTAGRAM', accountId: INSTAGRAM, mediaId: await media(f.admin, 2000, 500) })).toBe('mediaId: ASPECT_RATIO');
      expect(await problem({ platform: 'INSTAGRAM', accountId: INSTAGRAM, mediaId: await media(), caption: '#a '.repeat(31) })).toBe('caption: TOO_MANY_HASHTAGS');
      expect(await problem({ platform: 'INSTAGRAM', accountId: INSTAGRAM, mediaId: await media(), caption: '@abc '.repeat(21) })).toBe('caption: TOO_MANY_MENTIONS');
      expect(await problem({ accountId: FACEBOOK, caption: 'Offer {{discount}}' })).toBe('caption: MISSING_VALUE');
      expect(await problem({ accountId: FACEBOOK, eventId: (await event('DRAFT')).id })).toBe('The event date is not verified');
    });
    test('stores the exact words at submission and never changes them', async () => {
      const { FACEBOOK } = await connect();
      const day = await event('VERIFIED'), promotion = await offer('APPROVED');
      const row = await draft({ accountId: FACEBOOK, eventId: day.id, promotionId: promotion.id, caption: '{{festivalName}}: {{discount}} from {{companyName}}', callToAction: 'Call {{contactNumber}}', hashtags: ['#solar'] });
      const text = day.name + ': 5% from Dealer ' + f.dealerId.slice(0, 8);
      expect((await api('get', 'posts/' + row.id + '/preview').expect(200)).body.data).toMatchObject({ caption: text + '\n\nCall 0000000000\n\n#solar', sampled: [], problems: { caption: [], image: [], account: [] } });
      const sent = await submit(row);
      expect(sent).toMatchObject({ stage: 'PENDING_APPROVAL', content: { caption: text, callToAction: 'Call 0000000000', revision: 2 } });
      await prisma.marketingEvent.update({ where: { id: day.id }, data: { name: 'Renamed' } });
      await prisma.dealer.update({ where: { id: f.dealerId }, data: { phone: '1111111111' } });
      try { expect((await api('get', 'posts/' + row.id + '/preview').expect(200)).body.data.caption).toBe(text + '\n\nCall 0000000000\n\n#solar'); }
      finally { await prisma.dealer.update({ where: { id: f.dealerId }, data: { phone: '0000000000' } }); }
      // Destination, picture and text are part of the frozen revision, in the service and in the database.
      expect((await api('patch', 'posts/' + row.id).send({ ...f.v(sent), post: fields() }).expect(409)).body.error.code).toBe('INVALID_TRANSITION');
      for (const data of [{ socialAccountId: null }, { mediaId: await media() }, { caption: 'Other' }])
        await expect(prisma.marketingContent.update({ where: { id: sent.content.id }, data })).rejects.toThrow();
      // The submitter cannot decide, and one of the two decisions is not enough.
      expect(await codeOf(run()(ctx => decide(ctx, sent.approvals.content!.id, { revision: 2, action: 'approve' })))).toBe('PERMISSION_DENIED');
      expect(await codeOf(run(f.reviewer)(ctx => decide(ctx, sent.approvals.content!.id, { revision: 1, action: 'approve' })))).toBe('STALE_REVISION');
      await run(f.reviewer)(ctx => decide(ctx, sent.approvals.content!.id, { revision: 2, action: 'approve' }));
      expect(await codeOf(dry(await run()(ctx => getPost(ctx, row.id))))).toBe('APPROVAL_REQUIRED');
      await run(f.reviewer)(ctx => decide(ctx, sent.approvals.campaign!.id, { revision: 1, action: 'reject', comments: 'No' }));
      expect(await run()(ctx => getPost(ctx, row.id))).toMatchObject({ stage: 'REJECTED' });
    });
    test('cancels and keeps the record', async () => {
      const row = await submit(await draft({ accountId: (await connect()).FACEBOOK }));
      expect((await api('post', 'posts/' + row.id + '/cancel').send({ ...f.v(row), reason: 'Wrong day' }).expect(200)).body.data).toMatchObject({ stage: 'CANCELLED', cancellationReason: 'Wrong day', approvals: { content: { status: 'CANCELLED' } } });
      expect(await codeOf(dry({ ...row, updatedAt: (await run()(ctx => getPost(ctx, row.id))).updatedAt }))).toBe('APPROVAL_REQUIRED');
    });
  });

  describe('dry run', () => {
    test('publishes to the mock provider once and never looks live', async () => {
      const { FACEBOOK, INSTAGRAM } = await connect();
      const rows = [await approved({ accountId: FACEBOOK }), await approved({ platform: 'INSTAGRAM', accountId: INSTAGRAM, mediaId: await media() })];
      for (const row of rows) {
        const spies = (['publishFacebook','publishContainer'] as const).map(name => jest.spyOn(MockSocialProvider.prototype, name));
        const results = await Promise.all([1, 2, 3].map(() => api('post', 'posts/' + row.id + '/dry-run').send(f.v(row))));
        expect(results.some(r => r.status === 200)).toBe(true);
        expect(results.every(r => [200, 409].includes(r.status))).toBe(true);
        const again = (await api('post', 'posts/' + row.id + '/dry-run').send(f.v(row)).expect(200)).body.data;
        expect(again).toMatchObject({ simulated: true, provider: 'MOCK', post: { dryRun: { state: 'DRY_RUN_PASSED', url: null }, live: null } });
        expect(spies.reduce((sum, s) => sum + s.mock.calls.length, 0)).toBe(1);
        spies.forEach(s => s.mockRestore());
        const stored = await prisma.marketingDelivery.findMany({ where: { campaignId: row.id } });
        expect(stored).toHaveLength(1);
        expect(stored[0]).toMatchObject({ mode: 'DRY_RUN', providerId: null, attemptCount: 1 });
        await api('post', 'posts/' + row.id + '/dry-run', f.foreign).send(f.v(row)).expect(404);
        await api('post', 'posts/' + row.id + '/dry-run').send({ ...f.v(row), mode: 'LIVE' }).expect(400);
      }
    });
    test.each(['INVALID_AUTHORIZATION','MISSING_PERMISSIONS','INVALID_ACCOUNT','UNSUPPORTED_MEDIA','RATE_LIMITED','TRANSIENT','REJECTED','UNCERTAIN'])('records the simulated answer %s', async simulate => {
      const { FACEBOOK, INSTAGRAM } = await connect();
      const mediaId = await media();
      for (const more of [{ accountId: FACEBOOK }, { platform: 'INSTAGRAM', accountId: INSTAGRAM, mediaId }]) {
        const { post } = await dry(await approved(more), simulate);
        expect(post).toMatchObject({ dryRun: { state: 'FAILED', code: simulate }, live: null });
        // A failed simulation is not repeated either, and the synthetic account stays usable.
        expect((await dry(post)).post.dryRun).toMatchObject({ state: 'FAILED', code: simulate });
        expect(post.account).toMatchObject({ state: 'MOCK_CONNECTED' });
      }
    });
    test('continues a picture that is still being processed', async () => {
      const { INSTAGRAM } = await connect();
      const row = await approved({ platform: 'INSTAGRAM', accountId: INSTAGRAM, mediaId: await media() });
      expect((await dry(row, 'PROCESSING')).post.dryRun).toMatchObject({ state: 'PROCESSING', prepared: true });
      const spy = jest.spyOn(MockSocialProvider.prototype, 'createContainer');
      expect((await dry(row)).post.dryRun).toMatchObject({ state: 'DRY_RUN_PASSED' });
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
      const other = await approved({ platform: 'INSTAGRAM', accountId: INSTAGRAM, mediaId: await media() });
      await dry(other, 'PROCESSING');
      await prisma.marketingDelivery.updateMany({ where: { campaignId: other.id }, data: { containerExpiresAt: new Date(Date.now() - 1000) } });
      expect((await dry(other)).post.dryRun).toMatchObject({ state: 'FAILED', code: 'CONTAINER_EXPIRED' });
    });
    test('follows the switches', async () => {
      const row = await approved({ accountId: (await connect()).FACEBOOK });
      f.settings({ MARKETING_SOCIAL_ENCRYPTION_KEYS: keys });
      expect(await codeOf(dry(row))).toBe('SOCIAL_DISABLED');
      await api('get', 'posts').expect(200);
      live();
      expect(await codeOf(dry(row))).toBe('INVALID_TRANSITION');
      mock({ MARKETING_ENABLED: 'false' });
      await api('get', 'posts').expect(503);
      expect(await prisma.marketingDelivery.count({ where: { campaignId: row.id } })).toBe(0);
    });
    test('stops when the offer ends', async () => {
      const promotion = await offer('APPROVED', f.admin, f.reviewer, new Date(Date.now() + 1500));
      const row = await approved({ accountId: (await connect()).FACEBOOK, promotionId: promotion.id });
      await new Promise(resolve => setTimeout(resolve, 1600));
      expect(await codeOf(dry(row))).toBe('PROMOTION_EXPIRED');
    });
  });

  describe('live rules with a mocked provider', () => {
    beforeEach(live);
    const published = (id = '1_2'): Published => ({ outcome: 'PUBLISHED', id, url: null });
    const ready = async (platform: 'FACEBOOK'|'INSTAGRAM' = 'FACEBOOK') => {
      const grant = grantOf(number(), platform);
      const accountId = await connectReal(grant);
      const row = await approved({ platform, accountId, ...(platform === 'INSTAGRAM' ? { mediaId: await media() } : {}) });
      const id = await trusted()(ctx => startPublication(ctx, row.id, f.v(row), 'LIVE'));
      return { row, id, accountId, token: grant.accounts[0].token, now: () => prisma.marketingDelivery.findUniqueOrThrow({ where: { id } }), post: () => run()(ctx => getPost(ctx, row.id)) };
    };
    test('is closed for every role and every synthetic account', async () => {
      const row = await approved({ accountId: await connectReal(grantOf(number())) });
      expect(await codeOf(run()(ctx => startPublication(ctx, row.id, f.v(row), 'LIVE')))).toBe('LIVE_DISABLED');
      for (const extra of <Record<string, string>[]>[{ MARKETING_DRY_RUN: 'true' }, { MARKETING_SOCIAL_ENABLED: 'false' }, { MARKETING_META_APP_SECRET: '' }, { MARKETING_SOCIAL_ENCRYPTION_KEYS: '' }]) {
        f.settings({ ...liveSocial(), ...extra });
        expect(await codeOf(trusted()(ctx => startPublication(ctx, row.id, f.v(row), 'LIVE')))).toBe('LIVE_DISABLED');
      }
      mock();
      const synthetic = await approved({ accountId: (await connect()).FACEBOOK });
      live();
      expect(await codeOf(trusted()(ctx => startPublication(ctx, synthetic.id, f.v(synthetic), 'LIVE')))).toBe('ACCOUNT_UNAVAILABLE');
      const { id } = await ready();
      expect(await codeOf(advance(trusted(), id, new MockSocialProvider()))).toBe('LIVE_DISABLED');
      expect(await codeOf(advance(run(), id, new FakeMeta()))).toBe('LIVE_DISABLED');
    });
    test('publishes once with the stored credential, even when called at the same time', async () => {
      const p = await ready();
      const meta = new FakeMeta({ facebook: async () => { await new Promise(r => setTimeout(r, 150)); return published('10_20'); } });
      await Promise.allSettled([1, 2, 3, 4].map(() => advance(trusted(), p.id, meta)));
      await advance(trusted(), p.id, meta);
      expect(meta.calls).toEqual(['FACEBOOK']);
      expect([...meta.tokens]).toEqual([p.token]);
      expect(await p.now()).toMatchObject({ status: 'PUBLISHED', providerId: '10_20', attemptCount: 1 });
      expect((await p.post()).live).toMatchObject({ state: 'PUBLISHED', url: 'https://www.facebook.com/10_20' });
      expect(await trusted()(ctx => startPublication(ctx, p.row.id, f.v(p.row), 'LIVE'))).toBe(p.id);
      const audit = await prisma.marketingAuditLog.findMany({ where: { entityId: p.id } });
      expect(audit.map(a => a.action).sort()).toEqual(['SOCIAL_PUBLISHED','SOCIAL_PUBLISH_STARTED']);
    });
    test('never repeats an unclear publication', async () => {
      for (const facebook of [() => { throw new Error('connection lost'); }, () => ({ outcome: 'UNCERTAIN' as const, code: 'PROVIDER_ERROR' })]) {
        const p = await ready();
        const meta = new FakeMeta({ facebook });
        for (let i = 0; i < 3; i++) await advance(trusted(), p.id, meta);
        await reconcile(trusted(), p.id, meta);
        expect(meta.calls).toEqual(['FACEBOOK']);
        expect((await p.post()).live).toMatchObject({ state: 'UNCERTAIN', url: null });
      }
    });
    test('treats a stop during the request as unclear', async () => {
      const p = await ready();
      await prisma.marketingDelivery.update({ where: { id: p.id }, data: { status: 'PROCESSING', attemptCount: 1, lastAttemptAt: new Date(), publishStartedAt: new Date(Date.now() - 10 * 60000) } });
      const meta = new FakeMeta({ facebook: () => published() });
      await advance(trusted(), p.id, meta);
      expect(meta.calls).toEqual([]);
      expect((await p.post()).live!.state).toBe('UNCERTAIN');
      await reconcile(trusted(), p.id, meta);
      expect(await p.now()).toMatchObject({ status: 'UNCERTAIN', errorCode: 'NO_RESPONSE' });
    });
    test('keeps every Instagram step and continues from it', async () => {
      const p = await ready('INSTAGRAM');
      let state: ContainerState = 'IN_PROGRESS';
      const meta = new FakeMeta({ container: () => ({ outcome: 'CREATED', id: '700100' }), state: () => state, publish: () => published('17900') });
      await advance(trusted(), p.id, meta);
      expect(await p.now()).toMatchObject({ status: 'PROCESSING', containerId: '700100', publishStartedAt: null });
      await advance(trusted(), p.id, meta);
      state = 'FINISHED';
      await Promise.allSettled([1, 2, 3].map(() => advance(trusted(), p.id, meta)));
      await advance(trusted(), p.id, meta);
      expect(meta.calls.filter(c => c !== 'STATUS')).toEqual(['CONTAINER','PUBLISH']);
      expect(await p.now()).toMatchObject({ status: 'PUBLISHED', providerId: '17900', attemptCount: 1 });
      expect((await p.post()).live).toMatchObject({ state: 'PUBLISHED', url: null });
    });
    test('repeats only the harmless preparation', async () => {
      const p = await ready('INSTAGRAM');
      const lost = new FakeMeta({ container: () => ({ outcome: 'CREATED', id: '700200' }), state: () => 'FINISHED', publish: () => published('17901') });
      await prisma.marketingDelivery.update({ where: { id: p.id }, data: { status: 'PROCESSING', attemptCount: 1, lastAttemptAt: new Date() } });
      await advance(trusted(), p.id, lost);
      expect(lost.calls).toEqual([]);
      await prisma.marketingDelivery.update({ where: { id: p.id }, data: { lastAttemptAt: new Date(Date.now() - 10 * 60000) } });
      await advance(trusted(), p.id, lost);
      expect(lost.calls).toEqual(['CONTAINER','STATUS','PUBLISH']);
      expect(await p.now()).toMatchObject({ status: 'PUBLISHED', attemptCount: 2 });
    });
    test('resolves an unclear Instagram result only from proof', async () => {
      const p = await ready('INSTAGRAM');
      let state: ContainerState = 'FINISHED';
      const meta = new FakeMeta({ container: () => ({ outcome: 'CREATED', id: '700300' }), state: () => state, publish: () => ({ outcome: 'UNCERTAIN', code: 'NO_RESPONSE' }) });
      await advance(trusted(), p.id, meta);
      await reconcile(trusted(), p.id, meta);
      expect((await p.now()).status).toBe('UNCERTAIN');
      state = 'PUBLISHED';
      await reconcile(trusted(), p.id, meta);
      expect(await p.now()).toMatchObject({ status: 'PUBLISHED', providerId: null });
      expect(meta.calls.filter(c => c === 'PUBLISH')).toHaveLength(1);
    });
    test('stops for a withdrawn permission, a changed account and a cancelled post', async () => {
      const refused = await ready();
      await advance(trusted(), refused.id, new FakeMeta({ facebook: () => ({ outcome: 'REJECTED', code: 'INVALID_AUTHORIZATION' }) }));
      expect(await refused.now()).toMatchObject({ status: 'FAILED', errorCode: 'INVALID_AUTHORIZATION' });
      expect((await refused.post()).account).toMatchObject({ state: 'EXPIRED' });
      const none = new FakeMeta();
      const late = await ready();
      await prisma.marketingSocialAccount.update({ where: { id: late.accountId }, data: { tokenExpiresAt: new Date(Date.now() - 1000) } });
      expect(await codeOf(advance(trusted(), late.id, none))).toBe('ACCOUNT_UNAVAILABLE');
      const swapped = await ready(), source = await ready();
      const stolen = await prisma.marketingSocialCredential.findFirstOrThrow({ where: { socialAccountId: source.accountId } });
      await prisma.marketingSocialCredential.deleteMany({ where: { socialAccountId: source.accountId } });
      const { keyId, nonce, authTag, ciphertext } = stolen;
      await prisma.marketingSocialCredential.updateMany({ where: { socialAccountId: swapped.accountId }, data: { keyId, nonce, authTag, ciphertext } });
      expect(await codeOf(advance(trusted(), swapped.id, none))).toBe('CREDENTIAL_UNAVAILABLE');
      const cancelled = await ready();
      await run()(async ctx => cancelPost(ctx, cancelled.row.id, { ...f.v(await getPost(ctx, cancelled.row.id)), reason: 'x' }));
      await advance(trusted(), cancelled.id, none);
      expect(await cancelled.now()).toMatchObject({ status: 'CANCELLED', errorCode: 'CAMPAIGN_CANCELLED' });
      expect(none.calls).toEqual([]);
    });
  });

  describe('provider notices', () => {
    beforeEach(live);
    const send = (body: unknown, secret = '0'.repeat(32), raw = JSON.stringify(body)) => request(app).post('/api/marketing/webhooks/meta').set('X-Forwarded-For', '10.8.0.' + (caller++ & 255)).set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')).send(raw);
    const removed = (userId: string, time = Math.floor(Date.now() / 1000), more = {}) => ({ object: 'permissions', entry: [{ id: userId, uid: userId, time, changes: [{ field: 'connected', value: { verb: 'disconnected' } }], ...more }] });
    test('confirms the address only with the configured token', async () => {
      const ask = (token: string, mode = 'subscribe', value = '12345') => request(app).get('/api/marketing/webhooks/meta').query({ 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': value });
      const token = liveSocial().MARKETING_META_WEBHOOK_VERIFY_TOKEN;
      const ok = await ask(token).expect(200);
      expect([ok.text, ok.headers['content-type']]).toEqual(['12345', 'text/plain; charset=utf-8']);
      await ask('wrong').expect(401);
      await ask(token, 'other').expect(401);
      await ask(token, 'subscribe', '<script>').expect(401);
      f.settings();
      await ask('').expect(401);
      await send(removed('1')).expect(401);
    });
    test('ends only the connections of the person who removed the app', async () => {
      const [a, b] = [grantOf(number()), grantOf(number())];
      const [mine, other] = [await connectReal(a), await connectReal(b, f.foreign)];
      const state = async (id: string) => (await prisma.marketingSocialAccount.findUniqueOrThrow({ where: { id } })).status;
      await send(removed(a.userId), 'f'.repeat(32)).expect(401);
      await request(app).post('/api/marketing/webhooks/meta').send(removed(a.userId)).expect(401);
      const now = Math.floor(Date.now() / 1000);
      for (const body of [removed(a.userId, now - 3600), removed(a.userId, now + 86400), { ...removed(a.userId), object: 'page' }, removed(a.userId, now, { changes: [{ field: 'connected', value: { verb: 'connected' } }] }),
        removed(a.userId, now, { changes: [{ field: 'feed', value: { verb: 'disconnected' } }] })]) expect((await send(body).expect(200)).body.data).toEqual({ ended: 0 });
      expect(await state(mine)).toBe('CONNECTED');
      expect((await send(removed(a.userId)).expect(200)).body.data).toEqual({ ended: 1 });
      expect([await state(mine), await state(other)]).toEqual(['REVOKED','CONNECTED']);
      expect(await prisma.marketingSocialCredential.count({ where: { socialAccountId: mine } })).toBe(0);
      expect((await send(removed(a.userId)).expect(200)).body.data).toEqual({ ended: 0 });
      await connectReal(a);
      expect((await send(removed(a.userId, now - 5)).expect(200)).body.data).toEqual({ ended: 0 });
      expect(await state(mine)).toBe('CONNECTED');
      await send(null, undefined, '{"object":').expect(400);
      await send({ object: 'permissions' }).expect(400);
      await send(null, undefined, JSON.stringify({ object: 'x'.repeat(300 * 1024) })).expect(413);
    });
  });

  test('counts simulations and real posts separately', async () => {
    const before = (await api('get', 'posts/metrics', f.foreign).expect(200)).body.data;
    expect(before.live).toEqual({ published: 0, failed: 0, uncertain: 0 });
    const { FACEBOOK } = await connect(f.foreign);
    await dry(await approved({ accountId: FACEBOOK }, f.foreign, f.foreignReviewer), 'SUCCESS', f.foreign);
    await dry(await approved({ accountId: FACEBOOK }, f.foreign, f.foreignReviewer), 'REJECTED', f.foreign);
    await draft({}, f.foreign);
    const after = (await api('get', 'posts/metrics', f.foreign).expect(200)).body.data;
    expect(after).toEqual({ drafts: before.drafts + 1, pending: before.pending, approved: before.approved + 2,
      dryRun: { attempts: 2, passed: 1, failed: 1 }, live: { published: 0, failed: 0, uncertain: 0 } });
    const log = await f.api('get', 'audit-logs', f.foreign).query({ includeSocial: 'true', limit: '100' }).expect(200);
    expect(log.body.data.items.map((i: { action: string }) => i.action)).toEqual(expect.arrayContaining(['SOCIAL_POST_SUBMITTED','SOCIAL_DRY_RUN_PASSED','SOCIAL_DRY_RUN_FAILED']));
  });
});

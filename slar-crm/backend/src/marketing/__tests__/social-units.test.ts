import { createHmac, randomBytes } from 'crypto';
import { deflateSync } from 'zlib';
import { encryptionKeys, socialBlockers, socialConfig } from '../config/social';
import { imageProblems, readImage } from '../services/social-image';
import { classify, GraphRequest, MetaProvider, MockSocialProvider, Transport } from '../services/social-provider';
import { seal, unseal } from '../services/social-vault';
import { chunk, jpegFile, liveSocial, pngFile } from './social-files';

const saved = { ...process.env };
beforeEach(() => { for (const key of Object.keys(process.env)) if (key.startsWith('MARKETING_')) delete process.env[key]; });
afterAll(() => { process.env = saved; });
const key = (id: string) => id + ':' + randomBytes(32).toString('base64');
const code = (work: () => unknown) => { try { work(); return 'none'; } catch (e) { return (e as { code: string }).code; } };
const refused = (data: Buffer, type = 'image/jpeg') => readImage(data, type).then(() => 'accepted', e => e.message as string);

describe('credential encryption', () => {
  test('opens only with the same owner, key and bytes, and never repeats a nonce', () => {
    process.env.MARKETING_SOCIAL_ENCRYPTION_KEYS = key('k1');
    const one = seal('synthetic-token', ['a', 'b']);
    expect(unseal(one, ['a', 'b'])).toBe('synthetic-token');
    expect(JSON.stringify(one)).not.toContain('synthetic-token');
    expect([one.nonce.length, one.authTag.length]).toEqual([12, 16]);
    expect(code(() => unseal(one, ['ab', '']))).toBe('CREDENTIAL_UNAVAILABLE');
    expect(code(() => unseal(one, ['a', 'c']))).toBe('CREDENTIAL_UNAVAILABLE');
    for (const part of ['nonce','authTag','ciphertext'] as const) {
      const changed = Buffer.from(one[part]); changed[0] ^= 1;
      expect(code(() => unseal({ ...one, [part]: changed }, ['a', 'b']))).toBe('CREDENTIAL_UNAVAILABLE');
    }
    expect(code(() => unseal({ ...one, authTag: one.authTag.subarray(0, 4) }, ['a', 'b']))).toBe('CREDENTIAL_UNAVAILABLE');
    expect(new Set(Array.from({ length: 200 }, () => seal('x', []).nonce.toString('hex'))).size).toBe(200);
  });
  test('fails closed without a valid key and keeps old keys for rotation', () => {
    expect(code(() => seal('x', []))).toBe('NOT_CONFIGURED');
    const [k1, k2] = [key('k1'), key('k2')];
    for (const bad of ['', 'k1:short', 'k1:' + randomBytes(16).toString('base64'), k1 + ',broken', k1 + ',' + key('k1'), k1 + ',']) {
      process.env.MARKETING_SOCIAL_ENCRYPTION_KEYS = bad;
      expect(encryptionKeys()).toBeNull();
      expect(code(() => seal('x', []))).toBe('NOT_CONFIGURED');
    }
    process.env.MARKETING_SOCIAL_ENCRYPTION_KEYS = k1;
    const old = seal('x', []);
    process.env.MARKETING_SOCIAL_ENCRYPTION_KEYS = k2 + ',' + k1;
    expect(unseal(old, [])).toBe('x');
    expect(seal('x', []).keyId).toBe('k2');
    process.env.MARKETING_SOCIAL_ENCRYPTION_KEYS = k2;
    expect(code(() => unseal(old, []))).toBe('NOT_CONFIGURED');
  });
});

describe('configuration', () => {
  test('is closed by default and reports every missing part', () => {
    expect(socialBlockers({})).toEqual(['MARKETING_DISABLED','SOCIAL_DISABLED','DRY_RUN','APP','REDIRECT','ENCRYPTION','WEBHOOK']);
    expect(socialBlockers(liveSocial())).toEqual([]);
    expect(socialBlockers({ ...liveSocial(), MARKETING_DRY_RUN: undefined })).toEqual(['DRY_RUN']);
    expect(socialBlockers({ ...liveSocial(), MARKETING_DRY_RUN: 'no' })).toEqual(['DRY_RUN']);
    expect(socialBlockers({ ...liveSocial(), MARKETING_ENABLED: 'false' })).toContain('MARKETING_DISABLED');
    expect(socialBlockers({ ...liveSocial(), MARKETING_SOCIAL_ENABLED: 'false' })).toEqual(['SOCIAL_DISABLED']);
  });
  test.each(['http://app.example.invalid/marketing/social-posts/callback','https://app.example.invalid/other','https://app.example.invalid/marketing/social-posts/callback?x=1',
    'https://user@app.example.invalid/marketing/social-posts/callback','https://APP.example.invalid/marketing/social-posts/callback','not a url'])('refuses the redirect address %s', value => {
    expect(socialConfig({ MARKETING_META_REDIRECT_URI: value }).redirectUri).toBeNull();
  });
});

describe('images', () => {
  test('reads size and keeps only what the picture needs', async () => {
    const secret = Buffer.from('GPS 28.6139N');
    const source = jpegFile(1080, 1080, { extra: [[0xe1, Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0'), secret])], [0xfe, secret]], tail: Buffer.from('PK\x03\x04 hidden') });
    const image = await readImage(source, 'image/jpeg');
    expect(image).toMatchObject({ mimeType: 'image/jpeg', width: 1080, height: 1080 });
    expect(image.data.includes(secret)).toBe(false);
    expect(image.data.includes('hidden')).toBe(false);
    expect((await readImage(image.data, 'image/jpeg')).data.equals(image.data)).toBe(true);
  });
  test('keeps only the orientation from camera data', async () => {
    const exif = Buffer.concat([Buffer.from('Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0', 'latin1'), Buffer.from('SECRET')]);
    const image = await readImage(jpegFile(1200, 800, { extra: [[0xe1, exif]] }), 'image/jpeg');
    expect([image.width, image.height]).toEqual([800, 1200]);
    expect(image.data.includes('SECRET')).toBe(false);
    expect((await readImage(image.data, 'image/jpeg')).width).toBe(800);
  });
  test('accepts a complete PNG and drops text parts', async () => {
    const image = await readImage(pngFile(40, 30, { extra: chunk('tEXt', Buffer.from('Author\0Someone')) }), 'image/png');
    expect(image).toMatchObject({ mimeType: 'image/png', width: 40, height: 30 });
    expect(image.data.includes('Someone')).toBe(false);
  });
  test('refuses other files, false types and damaged files', async () => {
    const good = jpegFile(400, 400);
    expect(await refused(Buffer.from('MZ\x90\0 program'))).toBe('image: UNSUPPORTED');
    expect(await refused(Buffer.from('<svg onload="x"/>'), 'image/svg+xml')).toBe('image: UNSUPPORTED');
    expect(await refused(Buffer.from('GIF89a......'), 'image/gif')).toBe('image: UNSUPPORTED');
    expect(await refused(Buffer.alloc(0))).toBe('image: UNSUPPORTED');
    expect(await refused(good, 'image/png')).toBe('image: TYPE_MISMATCH');
    expect(await refused(good, 'text/html')).toBe('image: TYPE_MISMATCH');
    for (let cut = 3; cut < good.length; cut += 7) expect(await refused(good.subarray(0, cut))).toMatch(/^image: /);
    expect(await refused(jpegFile(400, 400, { frame: 0xc9 }))).toBe('image: UNSUPPORTED');
    expect(await refused(jpegFile(0, 400))).toBe('image: MALFORMED');
    const png = pngFile(20, 20);
    for (let cut = 8; cut < png.length; cut += 5) expect(await refused(png.subarray(0, cut), 'image/png')).toBe('image: MALFORMED');
    const flipped = Buffer.from(png); flipped[45] ^= 1;
    expect(await refused(flipped, 'image/png')).toBe('image: MALFORMED');
  });
  test('stops decompression bombs before unpacking them', async () => {
    expect(await refused(jpegFile(60000, 60000))).toBe('image: TOO_MANY_PIXELS');
    expect(await refused(pngFile(9000, 9000, { raw: Buffer.alloc(1) }), 'image/png')).toBe('image: TOO_MANY_PIXELS');
    // A tiny header with 200 MB of packed zeros behind it.
    const before = process.memoryUsage().arrayBuffers;
    expect(await refused(pngFile(10, 10, { packed: deflateSync(Buffer.alloc(200 * 1024 * 1024)) }), 'image/png')).toBe('image: MALFORMED');
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(250 * 1024 * 1024);
    expect(await refused(jpegFile(400, 400, { scans: 60 }))).toBe('image: MALFORMED');
    expect(await refused(Buffer.concat([jpegFile(400, 400), Buffer.alloc(8 * 1024 * 1024)]))).toBe('Request is too large');
  });
  test('applies the limits of each platform', () => {
    const shape = (width: number, height: number, mimeType = 'image/jpeg') => ({ width, height, mimeType, sizeBytes: 1000 });
    expect(imageProblems(shape(1080, 1080), 'INSTAGRAM')).toEqual([]);
    expect(imageProblems(shape(1080, 1350), 'INSTAGRAM')).toEqual([]);
    expect(imageProblems(shape(1080, 1400), 'INSTAGRAM')).toEqual(['ASPECT_RATIO']);
    expect(imageProblems(shape(2000, 1000), 'INSTAGRAM')).toEqual(['ASPECT_RATIO']);
    expect(imageProblems(shape(300, 300, 'image/png'), 'INSTAGRAM')).toEqual(['JPEG_ONLY','TOO_NARROW']);
    expect(imageProblems(shape(300, 900, 'image/png'), 'FACEBOOK')).toEqual([]);
    expect(imageProblems(shape(300, 300, 'image/webp'), 'FACEBOOK')).toEqual(['UNSUPPORTED']);
  });
});

describe('Meta client with a mocked connection', () => {
  const token = 'synthetic-page-token-000000';
  const page = { platform: 'FACEBOOK' as const, id: '1000200030004000', token };
  const insta = { ...page, platform: 'INSTAGRAM' as const, id: '17841400000000000' };
  const post = { deliveryId: 'd', caption: 'Hello', imageUrl: null as string | null, altText: null as string | null };
  const scopes = ['pages_show_list','pages_read_engagement','pages_manage_posts','instagram_basic','instagram_content_publish'];
  const debug = (more = {}) => ({ data: { app_id: '1234567890', is_valid: true, user_id: '555000555', scopes, expires_at: 0, data_access_expires_at: 1900000000, ...more } });
  // Answers by path. An unexpected request fails the test.
  const meta = (answers: Record<string, unknown>) => {
    const seen: GraphRequest[] = [];
    const transport: Transport = async request => {
      seen.push(request);
      const { origin, pathname } = new URL(request.url);
      expect(origin).toBe('https://graph.facebook.com');
      const path = pathname.replace('/v27.0/', '');
      if (!(path in answers)) throw new Error('Unexpected ' + path);
      const answer = typeof answers[path] === 'function' ? (answers[path] as (r: GraphRequest) => unknown)(request) : answers[path];
      if (answer instanceof Error) throw answer;
      const { status = 200, body = answer } = answer as { status?: number; body?: unknown };
      return { status, body };
    };
    return { provider: new MetaProvider(transport), seen };
  };
  const failed = (graphCode: number, status = 400) => ({ status, body: { error: { code: graphCode, message: 'secret text' } } });
  beforeEach(() => { Object.assign(process.env, liveSocial()); });

  test('never calls anything while one requirement is missing', async () => {
    process.env.MARKETING_DRY_RUN = 'true';
    const { provider, seen } = meta({});
    expect(await provider.publishFacebook(page, post)).toEqual({ outcome: 'REJECTED', code: 'LIVE_DISABLED' });
    expect(await provider.createContainer(insta, { ...post, imageUrl: 'https://x.invalid/a.jpg' })).toEqual({ outcome: 'REJECTED', code: 'LIVE_DISABLED' });
    expect(await provider.publishContainer(insta, '123456')).toEqual({ outcome: 'REJECTED', code: 'LIVE_DISABLED' });
    expect(await provider.containerState(insta, '123456')).toBe('UNKNOWN');
    await expect(provider.authorize('code', 'https://x.invalid')).rejects.toMatchObject({ code: 'LIVE_DISABLED' });
    expect(() => provider.authorizationUrl('s', 'r')).toThrow();
    expect(seen).toEqual([]);
  });
  test('builds the official sign-in address', () => {
    const url = new URL(meta({}).provider.authorizationUrl('state-1', process.env.MARKETING_META_REDIRECT_URI!));
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v27.0/dialog/oauth');
    expect(Object.fromEntries(url.searchParams)).toEqual({ client_id: '1234567890', redirect_uri: process.env.MARKETING_META_REDIRECT_URI, state: 'state-1', response_type: 'code',
      scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish' });
  });
  test('exchanges a code, checks the app and lists Pages with their Instagram accounts', async () => {
    const { provider, seen } = meta({
      'oauth/access_token': (r: GraphRequest) => ({ access_token: r.url.includes('fb_exchange_token=') ? 'long-lived-user-token-0001' : 'short-lived-user-token-001' }),
      debug_token: debug(),
      'me/accounts': (r: GraphRequest) => r.url.includes('after=') ? { data: [{ id: '222000222', name: 'Second', access_token: token + 'b', tasks: ['ANALYZE'] }] } :
        { data: [{ id: page.id, name: 'First', access_token: token, tasks: ['CREATE_CONTENT'], instagram_business_account: { id: insta.id, username: 'solar' } }], paging: { cursors: { after: 'c1' }, next: 'https://evil.invalid/' } },
    });
    const grant = await provider.authorize('the-code', process.env.MARKETING_META_REDIRECT_URI!);
    expect(grant).toMatchObject({ userId: '555000555', expiresAt: new Date(1900000000000).toISOString() });
    expect(grant.accounts.map(a => [a.platform, a.id, a.name, a.missing])).toEqual([['FACEBOOK', page.id, 'First', []], ['INSTAGRAM', insta.id, 'solar', []], ['FACEBOOK', '222000222', 'Second', ['CREATE_CONTENT']]]);
    // Calls with a token prove that this server holds the app secret.
    const proof = createHmac('sha256', process.env.MARKETING_META_APP_SECRET!).update('long-lived-user-token-0001').digest('hex');
    expect(new URL(seen[seen.length - 1].url).searchParams.get('appsecret_proof')).toBe(proof);
    expect(seen.map(r => r.method)).toEqual(['GET','GET','GET','GET','GET']);
  });
  test.each([[{ app_id: '999' }], [{ is_valid: false }], [{ user_id: undefined }]])('refuses a token that is not ours %#', async more => {
    const { provider } = meta({ 'oauth/access_token': { access_token: 'short-lived-user-token-001' }, debug_token: debug(more) });
    await expect(provider.authorize('c', 'r')).rejects.toMatchObject({ problem: 'INVALID_AUTHORIZATION' });
  });
  test('publishes text and pictures to a Page and stores only returned numbers', async () => {
    const { provider, seen } = meta({ debug_token: debug(), [page.id + '/feed']: { id: page.id + '_77' }, [page.id + '/photos']: { id: '88', post_id: page.id + '_78' } });
    expect(await provider.publishFacebook(page, post)).toEqual({ outcome: 'PUBLISHED', id: page.id + '_77', url: 'https://www.facebook.com/' + page.id + '_77' });
    expect(await provider.publishFacebook(page, { ...post, imageUrl: 'https://s3.invalid/x', altText: 'Panels' })).toMatchObject({ id: page.id + '_78' });
    expect(Object.fromEntries(seen[3].body!)).toMatchObject({ url: 'https://s3.invalid/x', caption: 'Hello', alt_text_custom: 'Panels' });
    // Page tokens travel in the header, not in the address.
    expect(seen[1].url).not.toContain(token);
    expect(seen[1].token).toBe(token);
  });
  test('separates a certain refusal from an unclear result', async () => {
    const attempt = async (answer: unknown) => { const r = await meta({ debug_token: debug(), [page.id + '/feed']: answer }).provider.publishFacebook(page, post); return [r.outcome, 'code' in r ? r.code : '']; };
    expect(await attempt(failed(190, 401))).toEqual(['REJECTED','INVALID_AUTHORIZATION']);
    expect(await attempt(failed(200, 403))).toEqual(['REJECTED','MISSING_PERMISSIONS']);
    expect(await attempt(failed(100))).toEqual(['REJECTED','INVALID_CONTENT']);
    expect(await attempt(failed(32))).toEqual(['REJECTED','RATE_LIMITED']);
    expect(await attempt(failed(506))).toEqual(['REJECTED','DUPLICATE_POST']);
    expect(await attempt(failed(368))).toEqual(['REJECTED','REJECTED']);
    expect(await attempt(failed(2, 500))).toEqual(['UNCERTAIN','PROVIDER_ERROR']);
    expect(await attempt(new Error('timeout'))).toEqual(['UNCERTAIN','NO_RESPONSE']);
    expect(await attempt({ id: 'strange' })).toEqual(['UNCERTAIN','NO_POST_ID']);
    expect(await attempt({})).toEqual(['UNCERTAIN','NO_POST_ID']);
    // Before the publishing request a missing answer is harmless.
    expect(await meta({ debug_token: new Error('timeout') }).provider.publishFacebook(page, post)).toEqual({ outcome: 'REJECTED', code: 'TRANSIENT' });
    expect(await meta({ debug_token: debug({ scopes: ['pages_show_list'] }) }).provider.publishFacebook(page, post)).toEqual({ outcome: 'REJECTED', code: 'MISSING_PERMISSIONS' });
    expect(await meta({ debug_token: debug({ is_valid: false }) }).provider.publishFacebook(page, post)).toEqual({ outcome: 'REJECTED', code: 'INVALID_AUTHORIZATION' });
  });
  test('publishes to Instagram in separate steps', async () => {
    const { provider, seen } = meta({ debug_token: debug(), [insta.id + '/media']: { id: '900100200' }, '900100200': { status_code: 'FINISHED' }, [insta.id + '/media_publish']: { id: '17900000000000001' } });
    expect(await provider.createContainer(insta, { ...post, imageUrl: 'https://s3.invalid/x', altText: 'Panels' })).toEqual({ outcome: 'CREATED', id: '900100200' });
    expect(await provider.containerState(insta, '900100200')).toBe('FINISHED');
    expect(await provider.publishContainer(insta, '900100200')).toEqual({ outcome: 'PUBLISHED', id: '17900000000000001', url: null });
    expect(Object.fromEntries(seen[1].body!)).toMatchObject({ image_url: 'https://s3.invalid/x', caption: 'Hello', alt_text: 'Panels' });
    expect(Object.fromEntries(seen[3].body!)).toMatchObject({ creation_id: '900100200' });
    expect(await provider.createContainer(insta, post)).toEqual({ outcome: 'REJECTED', code: 'UNSUPPORTED_MEDIA' });
    expect(await meta({ debug_token: debug(), [insta.id + '/media']: new Error('timeout') }).provider.createContainer(insta, { ...post, imageUrl: 'x' })).toEqual({ outcome: 'REJECTED', code: 'TRANSIENT' });
    expect(await meta({ [insta.id + '/media_publish']: new Error('timeout') }).provider.publishContainer(insta, '900100200')).toEqual({ outcome: 'UNCERTAIN', code: 'NO_RESPONSE' });
    expect(await meta({ '900100200': { status_code: 'NEW_VALUE' } }).provider.containerState(insta, '900100200')).toBe('UNKNOWN');
  });
  test('sorts documented error codes', () => {
    const sorted = (graphCode: number, status = 400) => classify(status, { error: { code: graphCode } });
    expect([190, 102].map(c => sorted(c))).toEqual(Array(2).fill('INVALID_AUTHORIZATION'));
    expect([3, 10, 200, 299].map(c => sorted(c))).toEqual(Array(4).fill('MISSING_PERMISSIONS'));
    expect([4, 17, 32, 341, 613, 80001, 80002].map(c => sorted(c))).toEqual(Array(7).fill('RATE_LIMITED'));
    expect([sorted(1), sorted(2), classify(503, 'x'), classify(429, null), classify(400, null)]).toEqual(['TRANSIENT','TRANSIENT','TRANSIENT','RATE_LIMITED','REJECTED']);
  });
});

test('the mock provider marks everything as synthetic', async () => {
  const mock = new MockSocialProvider();
  const grant = await mock.authorize('mock-code', '', 'dealer:abc');
  expect(grant.accounts.every(a => a.id.startsWith('mock_dealerabc') && /synthetic/i.test(a.name))).toBe(true);
  await expect(mock.authorize('real-code', '', 'company')).rejects.toMatchObject({ problem: 'INVALID_AUTHORIZATION' });
  const result = await mock.publishFacebook(grant.accounts[0], { deliveryId: '1', caption: 'x', imageUrl: null, altText: null });
  expect(result).toEqual({ outcome: 'PUBLISHED', id: 'mock_1', url: null });
});

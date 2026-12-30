// Run from slar-crm against built assets and the dedicated Phase 13B dashboard database.
'use strict';
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { launch, EN, HI } = require('../phase6b-browser/lib.cjs');

assert.match(process.env.DATABASE_URL || '', /@127\.0\.0\.1:55439\/rs_crm_phase13b_dashboard_test$/);
assert.equal(process.env.BROWSER_API_PORT, '4005');
assert.equal(process.env.MARKETING_DRY_RUN, 'true');
assert.match(process.env.PHASE6_FIXTURE_PASSWORD || '', /^[a-f0-9-]{50,80}$/);
const base = '/dealer/marketing/social-posts';
const appUrl = 'http://127.0.0.1:3010';
const apiUrl = 'http://127.0.0.1:4005';
const tag = randomUUID().slice(0, 8);
const publisherName = 'pilot-' + tag;
const reviewerName = 'reviewer-' + tag;
const facebookId = '180' + Date.now();
const instagramId = '179' + Date.now();
const providerToken = 'synthetic-only-page-token-' + tag;
const graphCalls = [];
const imageObjects = new Map();
const localFetch = global.fetch;
let uncertain = false;

const { hash } = require('../../../node_modules/bcryptjs');
const storage = require('../../../backend/dist/utils/s3');
storage.uploadBufferToS3 = async (data, key) => { imageObjects.set(key, data); };
storage.signedFileUrl = async key => 'https://storage.example.invalid/' + key;
storage.signedMarketingImage = async key => 'https://media.example.invalid/' + key + '?signature=stub';
const { required } = require('../../../backend/dist/marketing/services/social-provider');
const scopes = [...new Set([...required.FACEBOOK, ...required.INSTAGRAM])];
global.fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.origin === apiUrl || url.origin === appUrl) return localFetch(input, init);
  if (url.hostname === 'storage.example.invalid') {
    const bytes = imageObjects.get(url.pathname.slice(1));
    return bytes ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 });
  }
  if (url.hostname !== 'graph.facebook.com' || !url.pathname.startsWith('/v27.0/'))
    throw new Error('External call stopped by browser fixture');
  const edge = url.pathname.slice('/v27.0/'.length);
  if (init?.method === 'POST') graphCalls.push(edge);
  if (edge === 'oauth/access_token') return Response.json({ access_token: 'synthetic-only-oauth-token-' + tag });
  if (edge === 'debug_token') return Response.json({ data: {
    app_id: process.env.MARKETING_META_APP_ID, is_valid: true, user_id: '15119', scopes,
  } });
  if (edge === 'me/accounts') return Response.json({ data: [
    { id: facebookId, name: 'Approved fixture page', tasks: ['CREATE_CONTENT'], access_token: providerToken,
      instagram_business_account: { id: instagramId, username: 'approved_fixture' } },
    { id: '1800001000000', name: 'Outside pilot fixture', tasks: ['CREATE_CONTENT'], access_token: providerToken },
  ] });
  if (edge === facebookId + '/feed') {
    if (uncertain) throw new Error('Synthetic transport disconnected');
    return Response.json({ id: facebookId + '_101' });
  }
  if (edge === facebookId + '/photos') return Response.json({ id: '102', post_id: facebookId + '_102' });
  if (edge === instagramId + '/media') return Response.json({ id: '171100' });
  if (edge === '171100') return Response.json({ status_code: 'FINISHED' });
  if (edge === instagramId + '/media_publish') return Response.json({ id: '178000111' });
  throw new Error('Unrecognized fixture Graph operation');
};

const { app } = require('../../../backend/dist/index');
const { prisma } = require('../../../backend/dist/lib/clients');
const { authorized } = require('../../../backend/dist/marketing/services/access');
const { decide } = require('../../../backend/dist/marketing/services/approvals');
const { createPost, getPost, submitPost } = require('../../../backend/dist/marketing/services/social-posts');
const { addMedia } = require('../../../backend/dist/marketing/services/social-media');
const { jpegFile } = require('../../../backend/dist/marketing/__tests__/social-files');
const version = row => ({ revision: row.revision, updatedAt: row.updatedAt.toISOString() });
const liveWords = EN.socialPosts.pilot;

function api(page, method, relative, body) {
  return page.ev(`(async () => {
    const token = JSON.parse(localStorage.getItem('slarcrm-auth')).state.accessToken;
    const url = ${JSON.stringify(apiUrl + '/api/marketing/' + relative)};
    const request = await fetch(url, { method: ${JSON.stringify(method)}, headers: {
      Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'
    }, ...(${body === undefined ? 'false' : 'true'} ? { body: ${JSON.stringify(JSON.stringify(body ?? {}))} } : {}) });
    return { status: request.status, data: (await request.json()).data };
  })()`);
}

async function run() {
  const users = [];
  let server;
  let browser;
  try {
    const dealer = await prisma.dealer.create({ data: {
      companyName: 'Phase 13B fixture ' + tag, contactName: 'Synthetic operator', phone: '0000000000',
      email: publisherName + '-dealer@example.invalid', address: 'Synthetic',
    } });
    const scopeId = 'dealer:' + dealer.id;
    process.env.MARKETING_DEALER_IDS = dealer.id;
    await prisma.marketingScope.create({ data: { id: scopeId, dealerId: dealer.id } });
    const password = await hash(process.env.PHASE6_FIXTURE_PASSWORD, 10);
    for (const name of [publisherName, reviewerName]) {
      const row = await prisma.user.create({ data: { name, email: name + '@example.invalid', password, role: 'DEALER_ADMIN', dealerId: dealer.id } });
      users.push({ id: row.id, name, role: row.role, dealerId: dealer.id, zoneId: null });
    }
    const [publisher, reviewer] = users;
    const as = (actor, work) => authorized(actor, 'MARKETING_MANAGE', work);
    const createApproved = async (title, accountId, platform = 'FACEBOOK', mediaId = null) => {
      const draft = await as(publisher, ctx => createPost(ctx, {
        name: title, platform, accountId, caption: 'Synthetic approved caption for ' + title, mediaId, language: 'en',
      }));
      const submitted = await as(publisher, ctx => submitPost(ctx, draft.id, version(draft)));
      await as(reviewer, async ctx => {
        await decide(ctx, submitted.approvals.campaign.id, { revision: submitted.revision, action: 'approve' });
        await decide(ctx, submitted.approvals.content.id, { revision: submitted.content.revision, action: 'approve' });
      });
      return as(publisher, ctx => getPost(ctx, draft.id));
    };
    const scope = '?scopeId=' + encodeURIComponent(scopeId);
    server = app.listen(4005, '127.0.0.1');
    await once(server, 'listening');
    assert.equal((await fetch(apiUrl + '/health')).status, 200);
    browser = await launch();
    const page = await browser.page('meta-publisher');
    await page.login(publisherName);
    await page.go(base);
    await page.has(liveWords.DISABLED);
    await page.has(EN.socialPosts.connectMock);
    const mockStart = await api(page, 'POST', 'social/accounts/connect' + scope, {});
    assert.equal(mockStart.status, 201);
    const mockQuery = new URL(mockStart.data.authorizationUrl, appUrl).searchParams;
    const mockDiscovery = await api(page, 'POST', 'social/accounts/callback' + scope, {
      state: mockQuery.get('state'), code: mockQuery.get('code'),
    });
    const mockChoice = mockDiscovery.data.accounts.find(a => a.platform === 'FACEBOOK' && !a.missing.length);
    const synthetic = await api(page, 'POST', 'social/accounts' + scope, {
      attemptId: mockDiscovery.data.attemptId, accounts: [{ platform: mockChoice.platform, providerAccountId: mockChoice.providerAccountId }],
    });
    const simulated = await createApproved('Simulation fixture', synthetic.data.items[0].id);
    await page.go(base + '?draft=' + simulated.id);
    await page.click(EN.socialPosts.startDryRun);
    await page.has(EN.socialPosts.delivery.DRY_RUN_PASSED);
    console.log('PASS normal login, Social Accounts, default-off live capability and simulation');

    process.env.MARKETING_DRY_RUN = 'false';
    process.env.MARKETING_META_LIVE_ENABLED = 'true';
    await page.go(base);
    await page.has(liveWords.NOT_CONFIGURED);
    process.env.MARKETING_META_PILOT = JSON.stringify({
      scopeId, publishers: [publisher.id], accountManagers: [publisher.id], maxPublications: 5,
      startsAt: new Date(Date.now() - 500).toISOString(), endsAt: new Date(Date.now() + 15 * 60000).toISOString(),
      destinations: [{ platform: 'FACEBOOK', id: facebookId, format: 'TEXT' }, { platform: 'FACEBOOK', id: facebookId, format: 'IMAGE' },
        { platform: 'INSTAGRAM', id: instagramId, format: 'IMAGE' }],
    });
    await page.go(base);
    await page.has(liveWords.connect);
    const started = await api(page, 'POST', 'social/accounts/connect' + scope, {});
    assert.equal(started.status, 201);
    const login = new URL(started.data.authorizationUrl);
    const found = await api(page, 'POST', 'social/accounts/callback' + scope, { state: login.searchParams.get('state'), code: 'synthetic-only-code' });
    assert.equal(found.status, 200);
    assert.deepEqual(found.data.accounts.map(a => a.providerAccountId), [facebookId, instagramId]);
    const connected = await api(page, 'POST', 'social/accounts' + scope, {
      attemptId: found.data.attemptId, accounts: found.data.accounts.map(({ platform, providerAccountId }) => ({ platform, providerAccountId })),
    });
    assert.equal(connected.status, 201);
    const [pageAccount, instaAccount] = connected.data.items;
    await page.go(base);
    await page.has(pageAccount.displayName);

    const image = await addMedia(work => as(publisher, work), { buffer: jpegFile(1080, 1080), mimetype: 'image/jpeg', originalname: 'synthetic.jpg' }, {});
    const text = await createApproved('Facebook text fixture', pageAccount.id);
    const photo = await createApproved('Facebook photo fixture', pageAccount.id, 'FACEBOOK', image.id);
    const instagram = await createApproved('Instagram photo fixture', instaAccount.id, 'INSTAGRAM', image.id);
    const denied = await browser.page('meta-reviewer');
    await denied.login(reviewerName);
    await denied.go(base + '?draft=' + text.id);
    await denied.has(liveWords.PERMISSION_DENIED);
    const response = await api(denied, 'POST', 'social/posts/' + text.id + '/manual' + scope, {
      ...version(text), confirmed: true, contentId: text.content.id, contentRevision: text.content.revision, accountId: pageAccount.id, mediaId: null,
    });
    assert.equal(response.status, 403);
    await page.go(base + '?draft=' + simulated.id);
    await page.has(liveWords.ACCOUNT_UNAVAILABLE);
    console.log('PASS missing configuration, scoped permission and pilot-only discovery');

    const clickPublish = async row => {
      console.log('CHECK opening ' + row.name);
      await page.go(base + '?draft=' + row.id);
      await page.has(liveWords.ELIGIBLE);
      await page.click(EN.socialPosts.publish);
      await page.has(liveWords.confirmTitle);
      const dialog = await page.ev("[...document.querySelectorAll('.ant-modal-content')].filter(__v).at(-1)?.innerText");
      assert.ok(dialog.includes(row.account.providerAccountId) && dialog.includes(row.content.caption));
      if (row.media) assert.ok(dialog.includes(row.media.filename));
      const confirmButton = `[...document.querySelectorAll('.ant-modal-content button')].find(e => __v(e) && __n(e.innerText) === ${JSON.stringify(EN.socialPosts.publish)})`;
      await page.clickEl(confirmButton, 'confirm exact publication');
    };
    for (const row of [text, photo, instagram]) {
      await clickPublish(row);
      await page.has(liveWords.reported);
    }
    assert.deepEqual(graphCalls, [facebookId + '/feed', facebookId + '/photos', instagramId + '/media', instagramId + '/media_publish']);
    console.log('PASS exact confirmation and distinct mock Facebook text, Facebook image and Instagram image results');

    const pending = await createApproved('Stopped fixture', pageAccount.id);
    assert.equal((await api(page, 'POST', 'schedules/stop' + scope, { reason: 'Synthetic browser stop' })).status, 200);
    await page.go(base + '?draft=' + pending.id);
    await page.has(liveWords.SCHEDULE_INTERRUPTED);
    assert.equal((await api(page, 'POST', 'schedules/resume' + scope, {})).status, 200);
    uncertain = true;
    await clickPublish(pending);
    await page.has(EN.socialPosts.uncertainHelp);
    const metrics = await api(page, 'GET', 'social/posts/metrics' + scope);
    assert.equal(metrics.status, 200);
    assert.equal(metrics.data.dryRun.passed, 1);
    assert.equal(metrics.data.live.published, 3);
    assert.equal(metrics.data.live.uncertain, 1);
    assert.equal(await prisma.marketingSchedule.count({ where: { scopeId, mode: 'LIVE' } }), 0);
    await page.ev("localStorage.setItem('i18nextLng','hi');localStorage.setItem('theme-storage',JSON.stringify({state:{isDarkMode:true},version:0}));");
    await page.view(390, 844, true);
    await page.go(base + '?draft=' + pending.id);
    await page.has(HI.socialPosts.pilot.PUBLICATION_UNCERTAIN);
    console.log('PASS scoped emergency stop, uncertainty, separated metrics and Hindi mobile preview');
  } catch (error) {
    console.error('Browser fixture failed', error.message.replace(/https?:\/\/[^\s]+/g, '[URL]'));
    throw error;
  } finally {
    if (browser) await browser.close();
    if (server) {
      await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    }
    if (users.length) await prisma.user.updateMany({
      where: { id: { in: users.map(user => user.id) } }, data: { isActive: false, password: await hash(randomUUID(), 10) },
    });
    await prisma.$disconnect();
  }
}

run().catch(error => {
  console.error('Browser fixture failed', error.message.replace(/https?:\/\/[^\s]+/g, '[URL]'));
  process.exitCode = 1;
});

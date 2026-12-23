import request from 'supertest';
import { randomUUID } from 'crypto';
import { UserRole, JwtPayload } from '@slar-crm/shared';
import { prisma } from '../../lib/clients';
import { app } from '../../index';
import { generateAccessToken } from '../../utils/jwt';
import { checkHtml, checkPlaceholders, renderTemplate, safeUrl } from '../services/template-renderer';

const mail = { channel: 'EMAIL' as const, subject: 'Hello {{customerName}}', body: '<p>Hello {{ customerName }}</p>',
  textBody: null, ctaText: null, ctaUrl: null, hashtags: [] };
test.each([
  '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<p onclick="alert(1)">x</p>', '<iframe src="https://example.invalid"></iframe>',
  '<p style="background:url(https://example.invalid)">x</p>', '<svg/onload=alert(1)>', '<SCRIPT>x</SCRIPT>', '<!-- x -->', '<<p>script>', '<p', '<a>x</a>',
  '<a href="https://example.invalid" onmouseover="x">x</a>', '<object data="x"></object>', '<form action="https://example.invalid"></form>',
  '<style>p{}</style>', '<{{customerName}}>', '<p/>', '</br>', '<a href=\'https://example.invalid\'>x</a>',
])('refuses HTML %s', source => expect(checkHtml(source)).toBe('UNSAFE_HTML'));
test.each(['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'http://example.invalid', '//example.invalid', 'vbscript:x',
  'https://user:pass@example.invalid', 'https://example.invalid/{{customerName}}', '{{customerName}}', '&#106;avascript:x', ' https://example.invalid', ''])(
  'refuses link %s', url => expect(checkHtml('<a href="' + url + '">x</a>')).toBe('UNSAFE_URL'));
test.each(['<p>x', 'x</p>', '<p><strong>x</p></strong>'])('refuses unbalanced %s', source => expect(checkHtml(source)).toBe('UNBALANCED_HTML'));
test('accepts the documented tags', () => {
  expect(checkHtml('<h1>A</h1><ul><li><strong>B</strong> &amp; C</li></ul><br><a href="https://example.invalid/?a=1&amp;b=2">D</a><a href="{{bookingLink}}">E</a>')).toBeNull();
});
test.each([['{{customerName', 'MALFORMED_VARIABLE'], ['customerName}}', 'MALFORMED_VARIABLE'], ['{{customer.name}}', 'MALFORMED_VARIABLE'],
  ['{{{customerName}}}', 'MALFORMED_VARIABLE'], ['{{process.env.JWT_SECRET}}', 'MALFORMED_VARIABLE'], ['{{7*7}}', 'MALFORMED_VARIABLE'],
  ['{{constructor}}', 'UNKNOWN_VARIABLE'], ['{{toString}}', 'UNKNOWN_VARIABLE'], ['{{aadhaarNumber}}', 'UNKNOWN_VARIABLE'], ['{{customerName}} {{ discount }}', null]])(
  'checks placeholder %s', (source, problem) => expect(checkPlaceholders(source!).problem).toBe(problem));
test('escapes values for HTML only, once, and never expands them', () => {
  const value = `<img src=x onerror=alert(1)> "A" & 'B' {{website}}`;
  const out = renderTemplate(mail, { customerName: value, website: 'https://example.invalid/secret' });
  expect(out.html).toBe('<p>Hello &#60;img src=x onerror=alert(1)&#62; &#34;A&#34; &#38; &#39;B&#39; {{website}}</p>');
  expect(out.subject).toBe('Hello ' + value);
  expect(out.text).toBe('Hello ' + value);
});
test('line breaks cannot be injected into a subject', () => {
  expect(renderTemplate(mail, { customerName: 'A\r\nBcc: x@example.invalid' }).subject).toBe('Hello A Bcc: x@example.invalid');
});
test('missing and unsafe values are reported', () => {
  const out = renderTemplate({ ...mail, body: '<p>{{offerCode}}</p><a href="{{bookingLink}}">Book</a>' }, { bookingLink: 'javascript:alert(1)' });
  expect(out.missing).toEqual(['bookingLink','customerName','offerCode']);
  expect(out.html).toBe('<p>[offerCode]</p><a href="https://example.invalid/">Book</a>');
  expect(safeUrl('https://example.invalid/a?b=c&d=e')).toBe(true);
});
test('plain text and social output', () => {
  const out = renderTemplate({ ...mail, body: '<h1>A &amp; B</h1><p>One<br>Two</p>', ctaText: 'Book', ctaUrl: '{{bookingLink}}' },
    { customerName: 'C', bookingLink: 'https://example.invalid/?a=1&b=2' });
  expect(out.text).toBe('A & B\nOne\nTwo\n\nBook: https://example.invalid/?a=1&b=2');
  expect(out.html).toContain('<a href="https://example.invalid/?a=1&#38;b=2">Book</a>');
  expect(renderTemplate({ ...mail, channel: 'INSTAGRAM', subject: null, body: '{{festivalName}} <b>', hashtags: ['#Solar','#सौर'] }, { festivalName: 'Diwali' }))
    .toEqual({ subject: null, html: null, text: null, caption: 'Diwali <b>\n\n#Solar #सौर', missing: [] });
});

const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
db('Template library', () => {
  const [dealerId, foreignId] = [randomUUID(), randomUUID()];
  const [scopeId, foreignScope] = ['dealer:' + dealerId, 'dealer:' + foreignId];
  const actor = (dealer: string, role = UserRole.DEALER_ADMIN): JwtPayload => ({ id: randomUUID(), role, dealerId: dealer, name: 'Test', zoneId: null });
  const [admin, foreign, staff] = [actor(dealerId), actor(foreignId), actor(dealerId, UserRole.DEALER_STAFF)];
  const users = [admin, foreign, staff];
  const previous = { MARKETING_ENABLED: process.env.MARKETING_ENABLED, MARKETING_DEALER_IDS: process.env.MARKETING_DEALER_IDS };
  const api = (method: 'get'|'post'|'patch', path: string, user = admin, scope = scopeId) =>
    request(app)[method]('/api/marketing/' + path).set('Authorization', 'Bearer ' + generateAccessToken(user)).query({ scopeId: scope });
  const content = { channel: 'EMAIL', language: 'en', category: 'FESTIVAL_GREETING', subject: 'Happy {{festivalName}}', body: '<p>Dear {{customerName}}</p>' };
  const social = { channel: 'FACEBOOK', language: 'hi', category: 'PROMOTIONAL_OFFER', body: '{{companyName}} की ओर से {{discount}}', hashtags: ['#सौर'] };
  const create = (body: object) => api('post', 'templates').send(body);
  const save = async (body: object) => (await create(body).expect(201)).body.data;
  const v = (row: { version: number; updatedAt: string }) => ({ version: row.version, updatedAt: row.updatedAt });
  const render = async (template: object, extra = {}) => (await api('post', 'templates/preview').send({ template, ...extra }).expect(200)).body.data;
  beforeAll(async () => {
    process.env.MARKETING_ENABLED = 'true';
    process.env.MARKETING_DEALER_IDS = [dealerId, foreignId].join(',');
    await prisma.dealer.createMany({ data: [dealerId, foreignId].map(id => ({ id, companyName: id, contactName: 'Test',
      email: id + '@example.invalid', address: 'Test', phone: '0000000000' })) });
    await prisma.user.createMany({ data: users.map(({ id, dealerId, role }) => ({ id, dealerId, role, name: 'Test', email: id + '@example.invalid', password: 'no-login' })) });
    await prisma.marketingScope.createMany({ data: [{ id: scopeId, dealerId }, { id: foreignScope, dealerId: foreignId }] });
  }, 30000);
  afterAll(async () => {
    const where = { scopeId: { in: [scopeId, foreignScope] } };
    await prisma.marketingApproval.deleteMany({ where });
    await prisma.marketingContent.deleteMany({ where });
    await prisma.marketingCampaign.deleteMany({ where });
    await prisma.marketingPromotion.deleteMany({ where });
    await prisma.marketingEvent.deleteMany({ where });
    await prisma.marketingTemplate.deleteMany({ where });
    await prisma.marketingAuditLog.deleteMany({ where });
    await prisma.marketingScope.deleteMany({ where: { id: { in: [scopeId, foreignScope] } } });
    await prisma.campaignTemplate.deleteMany({ where: { dealerId } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
    await prisma.dealer.deleteMany({ where: { id: { in: [dealerId, foreignId] } } });
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    await prisma.$disconnect();
  }, 30000);

  test('creates, revises, duplicates and archives without overwriting content', async () => {
    const first = await save({ ...content, name: 'Diwali' });
    expect(first).toMatchObject({ version: 1, status: 'ACTIVE', variables: ['customerName','festivalName'], hashtags: [] });
    await create({ ...content, name: 'Diwali' }).expect(409);
    const revised = (await api('patch', 'templates/' + first.id).send({ ...v(first), template: { ...content, body: '<p>New {{companyName}}</p>', ctaText: 'Book', ctaUrl: '{{bookingLink}}' } }).expect(200)).body.data;
    expect(revised).toMatchObject({ version: 2, status: 'ACTIVE', name: 'Diwali', variables: ['bookingLink','companyName','festivalName'] });
    expect(revised.id).not.toBe(first.id);
    const old = (await api('get', 'templates/' + first.id).expect(200)).body.data;
    expect(old).toMatchObject({ body: content.body, version: 1, status: 'ARCHIVED' });
    expect(old.versions.map((r: { version: number }) => r.version)).toEqual([2, 1]);
    await api('patch', 'templates/' + first.id).send({ ...v(old), template: content }).expect(409);
    await api('patch', 'templates/' + revised.id).send({ ...v(revised), template: { ...content, language: 'hi' } }).expect(400);
    const copy = (await api('post', 'templates/' + revised.id + '/duplicate').send({ name: 'Diwali copy', language: 'hi' }).expect(201)).body.data;
    expect(copy).toMatchObject({ version: 1, language: 'hi', body: revised.body, ctaUrl: '{{bookingLink}}' });
    await api('post', 'templates/' + revised.id + '/duplicate').send({ name: 'Diwali' }).expect(409);
    await api('post', 'templates/' + revised.id + '/archive').send(v(first)).expect(409);
    const archived = (await api('post', 'templates/' + revised.id + '/archive').send(v(revised)).expect(200)).body.data;
    expect(archived.status).toBe('ARCHIVED');
    await api('patch', 'templates/' + revised.id).send({ ...v(archived), template: content }).expect(409);
    const actions = await prisma.marketingAuditLog.findMany({ where: { scopeId, entityType: 'MarketingTemplate' }, orderBy: { createdAt: 'asc' }, select: { action: true } });
    expect(actions.map(a => a.action)).toEqual(['TEMPLATE_CREATED','TEMPLATE_REVISED','TEMPLATE_DUPLICATED','TEMPLATE_ARCHIVED']);
  });
  test('concurrent edits create one version', async () => {
    const row = await save({ ...content, name: 'Race' });
    const edit = () => api('patch', 'templates/' + row.id).send({ ...v(row), template: content });
    expect((await Promise.all([edit(), edit()])).map(r => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.marketingTemplate.count({ where: { scopeId, name: 'Race' } })).toBe(2);
  });
  test('lists the newest version with filters', async () => {
    await save({ ...social, name: 'Offer 50%' });
    const list = async (query: object) => (await api('get', 'templates').query(query).expect(200)).body.data;
    expect((await list({})).items.map((r: { name: string }) => r.name).sort()).toEqual(['Diwali copy','Offer 50%','Race']);
    expect(await list({ status: 'ARCHIVED' })).toMatchObject({ total: 1, items: [{ name: 'Diwali', version: 2 }] });
    expect(await list({ search: '50%', channel: 'FACEBOOK', language: 'hi', category: 'PROMOTIONAL_OFFER' })).toMatchObject({ total: 1 });
    expect(await list({ search: '%' })).toMatchObject({ total: 1 });
    expect(await list({ channel: 'INSTAGRAM' })).toMatchObject({ total: 0, items: [] });
    await api('get', 'templates').query({ category: "x' OR 1=1" }).expect(400);
  });
  test.each([
    ['channel', { channel: 'WHATSAPP' }], ['language', { language: 'fr' }], ['category', { category: 'OTHER' }],
    ['subject', { subject: null }], ['body: UNSAFE_HTML', { body: '<script>x</script>' }], ['body: UNSAFE_URL', { body: '<a href="javascript:x">x</a>' }],
    ['body: UNKNOWN_VARIABLE', { body: '<p>{{password}}</p>' }], ['subject: MALFORMED_VARIABLE', { subject: '{{customerName' }],
    ['ctaUrl: UNSAFE_URL', { ctaText: 'x', ctaUrl: 'javascript:x' }], ['hashtags: SOCIAL_ONLY', { hashtags: ['#a'] }],
    ['body: EMAIL_ONLY_VARIABLE', { channel: 'INSTAGRAM', subject: null, body: 'Hi {{customerName}}' }],
    ['body: TOO_LONG', { channel: 'INSTAGRAM', subject: null, body: 'x'.repeat(2201) }], ['hashtags', { channel: 'INSTAGRAM', subject: null, hashtags: ['#a b'] }],
  ])('refuses %s', async (message, change) => {
    const { body } = await create({ ...content, name: 'Invalid', ...change }).expect(400);
    expect(body.error).toMatchObject({ code: 'INVALID_REQUEST' });
    expect(body.error.message.startsWith(message)).toBe(true);
    expect(await prisma.marketingTemplate.count({ where: { scopeId, name: 'Invalid' } })).toBe(0);
  });
  test('preview uses marked samples, escapes supplied values and stores nothing', async () => {
    const before = await prisma.marketingTemplate.count();
    const out = await render(content, { values: { customerName: '<b>x</b>' } });
    expect(out).toMatchObject({ html: '<p>Dear &#60;b&#62;x&#60;/b&#62;</p>', subject: 'Happy Sample Festival', missing: [], sampled: ['festivalName'], warnings: [] });
    await api('post', 'templates/preview').send({ template: content, values: { password: 'x' } }).expect(400);
    expect(await prisma.marketingTemplate.count()).toBe(before);
    expect(await prisma.marketingDelivery.count({ where: { scopeId } })).toBe(0);
  });
  test('preview takes event and offer facts from the scope and invents nothing', async () => {
    const event = await prisma.marketingEvent.create({ data: { scopeId, name: 'Sale day', category: 'PROMOTION', eventDate: new Date('2027-01-05'), year: 2027, createdBy: admin.id } });
    const offer = await prisma.marketingPromotion.create({ data: { scopeId, name: 'Offer', discountType: 'FIXED', discountValue: '10000', createdBy: admin.id,
      startsAt: new Date('2026-12-31T18:30:00Z'), expiresAt: new Date('2027-01-07T18:30:00Z') } });
    const template = { ...social, language: 'en', body: '{{eventName}} {{festivalName}} {{discount}} {{offerCode}} {{validUntil}}' };
    const out = await render(template, { eventId: event.id, promotionId: offer.id });
    expect(out.caption).toBe('Sale day [festivalName] ₹10,000 [offerCode] 7 January 2027\n\n#सौर');
    expect(out).toMatchObject({ missing: ['festivalName','offerCode'], sampled: [], warnings: ['EVENT_UNVERIFIED','OFFER_NOT_ACTIVE'] });
    for (const extra of [{ eventId: event.id }, { promotionId: offer.id }])
      await api('post', 'templates/preview', foreign, foreignScope).send({ template, ...extra }).expect(404);
  });
  test('ownership, roles and the disabled switch are enforced', async () => {
    const row = await save({ ...content, name: 'Private' });
    await api('get', 'templates/' + row.id, foreign, foreignScope).expect(404);
    await api('get', 'templates/' + row.id, foreign, scopeId).expect(403);
    await api('patch', 'templates/' + row.id, foreign, foreignScope).send({ ...v(row), template: content }).expect(404);
    await api('post', 'templates/' + row.id + '/archive', foreign, foreignScope).send(v(row)).expect(404);
    await api('post', 'templates/' + row.id + '/duplicate', foreign, foreignScope).send({ name: 'x' }).expect(404);
    await api('get', 'templates', staff).expect(403);
    expect((await api('get', 'templates', foreign, foreignScope).expect(200)).body.data.total).toBe(0);
    process.env.MARKETING_ENABLED = 'false';
    try { await api('get', 'templates').expect(503); await api('post', 'templates/preview').send({}).expect(503); }
    finally { process.env.MARKETING_ENABLED = 'true'; }
  });
  test('approved campaign content and legacy templates do not change', async () => {
    const legacy = await prisma.campaignTemplate.create({ data: { name: 'Legacy', type: 'EMAIL', body: 'Hello {{name}}', variables: [], dealerId, createdBy: admin.id } });
    const row = await save({ ...content, name: 'Used' });
    const campaign = await prisma.marketingCampaign.create({ data: { scopeId, name: 'Fixture', createdBy: admin.id } });
    const used = await prisma.marketingContent.create({ data: { scopeId, campaignId: campaign.id, channel: 'EMAIL', status: 'APPROVED', subject: row.subject, htmlBody: row.body, createdBy: admin.id } });
    const next = (await api('patch', 'templates/' + row.id).send({ ...v(row), template: { ...content, body: '<p>Changed</p>' } }).expect(200)).body.data;
    await api('post', 'templates/' + next.id + '/archive').send(v(next)).expect(200);
    expect(await prisma.marketingContent.findUnique({ where: { id: used.id } })).toEqual(used);
    expect(await prisma.campaignTemplate.findUnique({ where: { id: legacy.id } })).toEqual(legacy);
  });
});

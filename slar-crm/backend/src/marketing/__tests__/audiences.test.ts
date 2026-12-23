import request from 'supertest';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { UserRole, JwtPayload } from '@slar-crm/shared';
import { prisma } from '../../lib/clients';
import { app } from '../../index';
import { generateAccessToken } from '../../utils/jwt';
import { authorized } from '../services/access';
import { recipientSnapshots, resolveAudience } from '../services/audiences';

const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
db('Audiences and consent', () => {
  const [dealerId, foreignId] = [randomUUID(), randomUUID()];
  const [scopeId, foreignScope] = ['dealer:' + dealerId, 'dealer:' + foreignId];
  const actor = (dealer: string | null, role = UserRole.DEALER_ADMIN): JwtPayload =>
    ({ id: randomUUID(), role, dealerId: dealer, name: 'Test', zoneId: null });
  const [admin, foreign, staff] = [actor(dealerId), actor(foreignId), actor(dealerId, UserRole.DEALER_STAFF)];
  const users = [admin, foreign, staff];
  const zoneId = randomUUID();
  const previous = { MARKETING_ENABLED: process.env.MARKETING_ENABLED, MARKETING_DEALER_IDS: process.env.MARKETING_DEALER_IDS };
  const api = (method: 'get'|'post'|'patch', path: string, user = admin, scope = scopeId) =>
    request(app)[method]('/api/marketing/' + path).set('Authorization', 'Bearer ' + generateAccessToken(user)).query({ scopeId: scope });
  const mail = (name: string) => name + '-' + dealerId.slice(0, 8) + '@example.invalid';
  const all = { sources: ['RAW_LEAD','LEAD','CUSTOMER'] };
  const preview = async (filters: object, query = {}) =>
    (await api('post', 'audiences/preview').query(query).send(filters).expect(200)).body.data;
  const evidence = 'Synthetic signed form, file 7';
  const consent = async (email: string, operation: string, updatedAt?: string, extra = {}) =>
    api('post', 'consents').send({ email, operation, source: 'SIGNED_FORM', evidence, updatedAt, ...extra });
  const raw = (name: string, email: string | null, extra = {}, dealer: string | null = dealerId) => prisma.rawLead.create({ data: {
    name, phone: '0000000000', email, city: 'Surat', pincode: '395001', source: 'MANUAL', status: 'NEW', dealerId: dealer, ...extra } });
  const lead = async (name: string, email: string | null, extra = {}) => {
    const parent = await raw(name + ' raw', null, { city: 'Elsewhere', pincode: null, status: 'DUPLICATE' });
    return prisma.lead.create({ data: { leadCode: randomUUID(), rawLeadId: parent.id, name, phone: '0000000000', email, city: 'Delhi',
      assignedSalesperson: admin.id, zoneId, status: 'NEW', dealerId, ...extra } });
  };
  const customer = (name: string, email: string | null, extra = {}) => prisma.customer.create({ data: { customerCode: randomUUID(), name,
    phone: '0000000000', email, address: 'Test', city: 'Pune', pincode: '411001', zoneId, assignedSalesperson: admin.id, status: 'ACTIVE', dealerId, ...extra } });
  const source = async () => JSON.stringify([await prisma.rawLead.findMany({ where: { dealerId }, orderBy: { id: 'asc' } }),
    await prisma.lead.findMany({ where: { dealerId }, orderBy: { id: 'asc' } }), await prisma.customer.findMany({ where: { dealerId }, orderBy: { id: 'asc' } })]);

  beforeAll(async () => {
    process.env.MARKETING_ENABLED = 'true';
    process.env.MARKETING_DEALER_IDS = [dealerId, foreignId].join(',');
    await prisma.dealer.createMany({ data: [dealerId, foreignId].map(id => ({ id, companyName: id, contactName: 'Test',
      email: id + '@example.invalid', address: 'Test', phone: '0000000000' })) });
    await prisma.user.createMany({ data: users.map(({ id, dealerId, role }) => ({ id, dealerId, role, name: 'Test', email: id + '@example.invalid', password: 'no-login' })) });
    await prisma.marketingScope.createMany({ data: [{ id: scopeId, dealerId }, { id: foreignScope, dealerId: foreignId }] });
    await prisma.zone.create({ data: { id: zoneId, name: 'West ' + dealerId.slice(0, 8), city: 'Test', coordinates: [] } });
    // One person in all three sources, one shared address, and unusable addresses.
    await raw('Asha Rao', '  ' + mail('ASHA') + ' ', { status: 'INTERESTED' });
    await lead('Asha Rao', mail('asha'), { status: 'WON' });
    await customer('Asha  rao', mail('asha'), { status: 'COMPLETED' });
    await raw('First Person', mail('shared'));
    await customer('Second Person', mail('shared'));
    await raw('No email', null); await raw('Blank email', '   '); await raw('Bad email', 'not-an-email');
    await customer('Withdrawn', mail('withdrawn')); await customer('Unknown', mail('unknown'));
    await lead('Unsubscribed', mail('unsubscribed')); await lead('Suppressed', mail('suppressed'));
    await raw('Foreign', mail('foreign'), {}, foreignId); await raw('Company', mail('company'), {}, null);
  }, 30000);
  afterAll(async () => {
    const where = { scopeId: { in: [scopeId, foreignScope] } };
    await prisma.marketingRecipient.deleteMany({ where });
    await prisma.marketingCampaign.deleteMany({ where });
    await prisma.marketingAudience.deleteMany({ where });
    await prisma.marketingConsent.deleteMany({ where });
    await prisma.marketingAuditLog.deleteMany({ where });
    await prisma.marketingScope.deleteMany({ where: { id: { in: [scopeId, foreignScope] } } });
    const owned = { dealerId: { in: [dealerId, foreignId] } };
    await prisma.lead.deleteMany({ where: owned }); await prisma.customer.deleteMany({ where: owned });
    await prisma.rawLead.deleteMany({ where: { OR: [owned, { email: mail('company') }] } });
    await prisma.zone.delete({ where: { id: zoneId } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
    await prisma.dealer.deleteMany({ where: { id: { in: [dealerId, foreignId] } } });
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    await prisma.$disconnect();
  }, 30000);

  test('nobody is eligible without recorded consent, and nothing is opted in', async () => {
    const { counts } = await preview(all);
    expect(counts).toMatchObject({ eligible: 0, uniqueEmails: 6, excluded: 6 });
    expect(counts.exclusions).toEqual({ MISSING: 6, UNKNOWN: 0, WITHDRAWN: 0, UNSUBSCRIBED: 0, SUPPRESSED: 0 });
    expect(await prisma.marketingConsent.count({ where: { scopeId } })).toBe(0);
  });
  test('counts are consistent across consent states and duplicate sources', async () => {
    for (const name of ['asha','shared','withdrawn','unsubscribed','suppressed']) await consent(mail(name), 'GRANT').then(r => expect(r.status).toBe(200));
    await prisma.marketingConsent.create({ data: { scopeId, email: mail('unknown'), source: 'IMPORT' } });
    for (const [name, operation] of [['withdrawn','WITHDRAW'],['unsubscribed','UNSUBSCRIBE'],['suppressed','SUPPRESS']]) {
      const row = await prisma.marketingConsent.findFirstOrThrow({ where: { scopeId, email: mail(name) } });
      expect((await consent(mail(name), operation, row.updatedAt.toISOString())).status).toBe(200);
    }
    const { counts, items, total } = await preview(all);
    // 11 visible records plus the raw lead behind each of three sales leads
    expect(counts).toEqual({ matched: 15, bySource: { RAW_LEAD: 8, LEAD: 3, CUSTOMER: 4 }, missingEmail: 5, invalidEmail: 1,
      validRecords: 9, duplicateRecords: 3, uniqueEmails: 6, eligible: 2, excluded: 4,
      exclusions: { MISSING: 0, UNKNOWN: 1, WITHDRAWN: 1, UNSUBSCRIBED: 1, SUPPRESSED: 1 } });
    expect(counts.validRecords + counts.missingEmail + counts.invalidEmail).toBe(counts.matched);
    expect(total).toBe(6);
    expect(items.find((i: { displayName: string }) => i.displayName === 'Asha  rao')).toMatchObject({ outcome: 'ELIGIBLE', sources: ['CUSTOMER','LEAD','RAW_LEAD'] });
    const eligible = await preview(all, { outcome: 'ELIGIBLE' });
    expect(eligible.items).toHaveLength(2);
    // Different people share this address, so neither name is used.
    expect(eligible.items.map((i: { displayName: string | null }) => i.displayName)).toContain(null);
    expect(JSON.stringify(eligible)).not.toContain(mail('asha'));
    expect(Object.keys(eligible.items[0]).sort()).toEqual(['displayName','email','outcome','sources']);
  });
  test('filters use source status, city, pincode and zone', async () => {
    const matched = async (filters: object) => (await preview(filters)).counts.matched;
    expect(await matched({ sources: ['RAW_LEAD'], rawLeadStatuses: ['INTERESTED'] })).toBe(1);
    expect(await matched({ sources: ['LEAD'], leadStatuses: ['WON'] })).toBe(1);
    expect(await matched({ sources: ['CUSTOMER'], customerStatuses: ['COMPLETED'] })).toBe(1);
    expect(await matched({ sources: ['CUSTOMER'], customerStatuses: ['ACTIVE'] })).toBe(3);
    expect(await matched({ sources: ['RAW_LEAD','LEAD'], rawLeadStatuses: ['NEW'], leadStatuses: ['WON'] })).toBe(5);
    expect(await matched({ ...all, locations: ['sURAT'] })).toBe(5);
    expect(await matched({ ...all, locations: ['411001'] })).toBe(4);
    expect(await matched({ ...all, locations: ['west ' + dealerId.slice(0, 8)] })).toBe(7);
    expect(await matched({ ...all, locations: ['%'] })).toBe(0);
  });
  test.each([
    ['sources', { sources: [] }], ['sources', { sources: ['USER'] }], ['rawLeadStatuses', { sources: ['RAW_LEAD'], rawLeadStatuses: ['WON'] }],
    ['leadStatuses', { sources: ['RAW_LEAD'], leadStatuses: ['WON'] }], ['locations', { ...all, locations: [''] }],
    ['locations', { ...all, locations: [{ contains: 'a' }] }],
  ])('rejects invalid filter %s %j', async (field, filters) => {
    const { body } = await api('post', 'audiences/preview').send(filters).expect(400);
    expect(body.error.message.startsWith(field + ': ')).toBe(true);
  });
  test('arbitrary query objects and foreign owners are refused', async () => {
    await api('post', 'audiences/preview').send({ ...all, where: { dealerId: foreignId } }).expect(400);
    await api('post', 'audiences/preview').send({ ...all, dealerId: foreignId }).expect(400);
    await api('post', 'audiences/preview', admin, foreignScope).send(all).expect(403);
    await api('post', 'audiences/preview', admin, 'company').send(all).expect(403);
    await api('post', 'audiences/preview', staff).send(all).expect(403);
    const other = (await api('post', 'audiences/preview', foreign, foreignScope).send(all).expect(200)).body.data;
    expect(other.counts).toMatchObject({ matched: 1, eligible: 0 });
  });
  test('saved audiences keep both lead status sets, support search, paging and stale checks', async () => {
    const body = { ...all, name: 'Gujarat 100%', description: 'Synthetic', locations: ['Surat','surat'], rawLeadStatuses: ['NEW'], leadStatuses: ['NEW','WON'], customerStatuses: ['ACTIVE'] };
    const row = (await api('post', 'audiences').send(body).expect(201)).body.data;
    expect(row).toMatchObject({ ...body, locations: ['Surat'], scopeId });
    const edited = (await api('patch', 'audiences/' + row.id).send({ updatedAt: row.updatedAt, audience: { ...body, name: 'Renamed_audience' } }).expect(200)).body.data;
    expect(edited.name).toBe('Renamed_audience');
    await api('patch', 'audiences/' + row.id).send({ updatedAt: row.updatedAt, audience: body }).expect(409);
    await prisma.marketingAudience.createMany({ data: Array.from({ length: 21 }, (_v, i) => ({ scopeId, name: 'Page ' + i, sources: ['LEAD' as const], createdBy: admin.id })) });
    const list = async (query: object) => (await api('get', 'audiences').query(query).expect(200)).body.data;
    expect(await list({ search: 'renamed_' })).toMatchObject({ total: 1, items: [{ id: row.id }] });
    expect(await list({ search: 'page%' })).toMatchObject({ total: 0 });
    expect((await list({ page: 2 })).items).toHaveLength(2);
    expect((await api('get', 'audiences/' + row.id + '/preview').expect(200)).body.data.counts.matched).toBe(4);
    await api('get', 'audiences/' + row.id, foreign, foreignScope).expect(404);
    await api('get', 'audiences/' + row.id + '/preview', foreign, foreignScope).expect(404);
    await api('patch', 'audiences/' + row.id, foreign, foreignScope).send({ updatedAt: edited.updatedAt, audience: body }).expect(404);
    await prisma.marketingCampaign.create({ data: { scopeId, name: 'Submitted', status: 'APPROVED', audienceId: row.id, createdBy: admin.id } });
    await api('patch', 'audiences/' + row.id).send({ updatedAt: edited.updatedAt, audience: body }).expect(409);
    expect(await prisma.marketingAuditLog.count({ where: { scopeId, entityId: row.id } })).toBe(2);
  });
  test('previews store no recipients or deliveries and leave CRM records unchanged', async () => {
    const before = await source();
    await preview(all);
    expect(await source()).toBe(before);
    expect(await prisma.marketingRecipient.count({ where: { scopeId } })).toBe(0);
    expect(await prisma.marketingDelivery.count({ where: { scopeId } })).toBe(0);
  });
  test('a later campaign can store the resolved snapshot, and withdrawal overrides it', async () => {
    const audience = await prisma.marketingAudience.create({ data: { scopeId, name: 'Snapshot', sources: ['RAW_LEAD','LEAD','CUSTOMER'], createdBy: admin.id } });
    const campaign = await prisma.marketingCampaign.create({ data: { scopeId, name: 'Fixture', createdBy: admin.id } });
    const rows = await authorized(admin, 'MARKETING_MANAGE', ctx => recipientSnapshots(ctx, audience.id, campaign.id));
    expect(rows).toHaveLength(2);
    await prisma.marketingRecipient.createMany({ data: rows as Prisma.MarketingRecipientCreateManyInput[] });
    const row = await prisma.marketingConsent.findFirstOrThrow({ where: { scopeId, email: mail('asha') } });
    expect((await consent(mail('asha'), 'WITHDRAW', row.updatedAt.toISOString())).status).toBe(200);
    const { counts } = await authorized(admin, 'MARKETING_VIEW', ctx => resolveAudience(ctx, { audienceId: audience.id }));
    expect(counts).toMatchObject({ eligible: 1, exclusions: { WITHDRAWN: 2 } });
    await expect(authorized(foreign, 'MARKETING_VIEW', ctx => resolveAudience(ctx, { audienceId: audience.id }))).rejects.toMatchObject({ statusCode: 404 });
  });
  test('consent is scoped, evidence is required and proof cannot be supplied', async () => {
    const email = mail('foreign');
    expect((await consent(email, 'GRANT')).status).toBe(200);
    const other = (await api('post', 'audiences/preview', foreign, foreignScope).send(all).expect(200)).body.data;
    expect(other.counts).toMatchObject({ eligible: 0, exclusions: { MISSING: 1 } });
    for (const extra of [{ evidence: '' }, { evidence: 'short' }, { evidence: undefined }, { source: 'VERIFIED' }, { grantedAt: '2020-01-01T00:00:00Z' },
      { auditMetadata: { verification: 'VERIFIED' } }, { actorId: foreign.id }, { scopeId: foreignScope }, { email: [email, mail('new')] }])
      expect((await consent(mail('new'), 'GRANT', undefined, extra)).status).toBe(400);
    expect(await prisma.marketingConsent.count({ where: { email: mail('new') } })).toBe(0);
    const row = await prisma.marketingConsent.findFirstOrThrow({ where: { scopeId, email } });
    await api('get', 'consents/' + row.id, foreign, foreignScope).expect(404);
    await api('post', 'consents', staff).send({ email, operation: 'GRANT', source: 'OTHER', evidence }).expect(403);
    await api('post', 'consents', admin, foreignScope).send({ email, operation: 'GRANT', source: 'OTHER', evidence }).expect(403);
  });
  test('opt-outs cannot be reversed and a released suppression is not a grant', async () => {
    const email = mail('Lifecycle').toUpperCase();
    let row = (await consent('  ' + email + ' ', 'GRANT')).body.data;
    expect(row).toMatchObject({ email: email.toLowerCase(), status: 'GRANTED', source: 'MANUAL:SIGNED_FORM', verification: 'MANUAL_ASSERTION' });
    expect((await consent(email, 'SUPPRESS')).status).toBe(409);
    row = (await consent(email, 'SUPPRESS', row.updatedAt)).body.data;
    expect(row).toMatchObject({ status: 'SUPPRESSED', suppressionReason: evidence });
    expect((await consent(email, 'GRANT', row.updatedAt)).status).toBe(409);
    row = (await consent(email, 'RELEASE', row.updatedAt)).body.data;
    expect(row).toMatchObject({ status: 'UNKNOWN', grantedAt: null, suppressionReason: null });
    row = (await consent(email, 'GRANT', row.updatedAt)).body.data;
    row = (await consent(email, 'WITHDRAW', row.updatedAt)).body.data;
    row = (await consent(email, 'GRANT', row.updatedAt)).body.data;
    row = (await consent(email, 'SUPPRESS', row.updatedAt)).body.data;
    row = (await consent(email, 'UNSUBSCRIBE', row.updatedAt)).body.data;
    expect(row.status).toBe('SUPPRESSED');
    row = (await consent(email, 'RELEASE', row.updatedAt)).body.data;
    expect(row.status).toBe('UNSUBSCRIBED');
    expect((await consent(email, 'GRANT', row.updatedAt)).status).toBe(409);
    const detail = (await api('get', 'consents/' + row.id).expect(200)).body.data;
    expect(detail.history.map((h: { operation: string }) => h.operation)).toEqual(['RELEASE','UNSUBSCRIBE','SUPPRESS','GRANT','WITHDRAW','GRANT','RELEASE','SUPPRESS','GRANT']);
    const logs = await prisma.marketingAuditLog.findMany({ where: { scopeId, entityId: row.id } });
    expect(logs).toHaveLength(9);
    expect(JSON.stringify(logs)).not.toMatch(/example\.invalid|Synthetic/);
  });
  test('a failed audit write rolls the consent change back', async () => {
    const email = mail('atomic');
    await prisma.$executeRawUnsafe(`CREATE FUNCTION p7_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW."scopeId" = '${scopeId}' THEN RAISE EXCEPTION 'synthetic'; END IF; RETURN NEW; END $$`);
    try {
      await prisma.$executeRawUnsafe('CREATE TRIGGER p7_fail BEFORE INSERT ON "MarketingAuditLog" FOR EACH ROW EXECUTE FUNCTION p7_fail()');
      expect((await consent(email, 'GRANT')).status).toBe(500);
    } finally {
      await prisma.$executeRawUnsafe('DROP FUNCTION p7_fail() CASCADE');
    }
    expect(await prisma.marketingConsent.count({ where: { email } })).toBe(0);
  });
  test('concurrent first decisions create one record', async () => {
    const results = await Promise.all([consent(mail('race'), 'GRANT'), consent(mail('race'), 'UNSUBSCRIBE')]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.marketingConsent.count({ where: { email: mail('race') } })).toBe(1);
  });
  test('consent search is scoped and filtered, and audit history can be read', async () => {
    const find = async (body: object, user = admin, scope = scopeId) => (await api('post', 'consents/search', user, scope).send(body).expect(200)).body.data;
    expect(await find({ search: 'SHARED-' })).toMatchObject({ total: 1, items: [{ email: mail('shared'), status: 'GRANTED', channel: 'EMAIL' }] });
    expect((await find({ status: 'SUPPRESSED' })).items.map((i: { email: string }) => i.email)).toEqual([mail('suppressed')]);
    expect(await find({}, foreign, foreignScope)).toMatchObject({ total: 0 });
    const audit = async (query: object) => (await api('get', 'audit-logs').query(query).expect(200)).body.data.items;
    expect((await audit({ action: 'SUPPRESSION_CHANGED' })).length).toBeGreaterThan(0);
    expect((await audit({})).length).toBe(0);
    expect((await audit({ includeLibrary: 'true' })).length).toBeGreaterThan(0);
    const metrics = (await api('get', 'library/metrics').expect(200)).body.data;
    expect(metrics).toEqual({ audiences: 23, templates: 0, consents: await prisma.marketingConsent.count({ where: { scopeId, status: 'GRANTED' } }) });
  });
  test('disabled marketing closes every audience and consent route', async () => {
    process.env.MARKETING_ENABLED = 'false';
    try {
      for (const path of ['audiences','audiences/' + randomUUID(),'consents/' + randomUUID(),'library/metrics']) await api('get', path).expect(503);
      for (const path of ['audiences','audiences/preview','consents','consents/search']) await api('post', path).send({}).expect(503);
    } finally { process.env.MARKETING_ENABLED = 'true'; }
  });
});

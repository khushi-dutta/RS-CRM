import request from 'supertest';
import { randomUUID } from 'crypto';
import { UserRole, JwtPayload } from '@slar-crm/shared';
import { prisma } from '../../lib/clients';
import { app } from '../../index';
import { generateAccessToken } from '../../utils/jwt';
import { calculate, offerFields, customerFields } from '../services/discount-calculator';

const start = new Date(Date.now() - 86400000).toISOString();
const end = new Date(Date.now() + 86400000 * 10).toISOString();
const base = { name: 'Test offer', discountType: 'FIXED', discountValue: '10000', startsAt: start, expiresAt: end };
const money = (offer: object, customer: object = { price: '300000' }, approved = false) =>
  calculate(offerFields.parse({ ...base, ...offer }), customerFields.parse(customer), new Date(), approved);
test.each([
  [{}, '10000.00', '290000.00'],
  [{ discountType: 'PERCENTAGE', discountValue: '5' }, '15000.00', '285000.00'],
  [{ discountType: 'PERCENTAGE', discountValue: '5', maxDiscount: '10000' }, '10000.00', '290000.00'],
  [{ discountValue: '400000' }, '300000.00', '0.00'],
] as const)('calculates amount %#', (offer, amount, final) => {
  expect(money(offer)).toMatchObject({ discount: amount, final, eligible: false });
});
test('rounds half up using decimal arithmetic', () => {
  expect(money({ discountType: 'PERCENTAGE', discountValue: '5' }, { price: '0.10' }).discount).toBe('0.01');
});
test('preserves minor units for maximum supported prices', () => {
  expect(money({ discountValue: '0.01' }, { price: '9999999999999999.99' }).final).toBe('9999999999999999.98');
});
test.each([{ discountValue: '-1' }, { discountType: 'PERCENTAGE', discountValue: '101' },
  { discountValue: '1.001' }, { maxDiscount: '0' }, { minCapacityKw: '6', maxCapacityKw: '5' },
  { expiresAt: start }, { actorId: randomUUID() }])('rejects invalid %j', payload => {
  expect(offerFields.safeParse({ ...base, ...payload }).success).toBe(false);
});
test('rejects negative price', () => expect(customerFields.safeParse({ price: '-1' }).success).toBe(false));
test('requires matching location, category, capacity, currency and order', () => {
  const offer = { minOrder: '500000', minCapacityKw: '6', projectCategories: ['COMMERCIAL'], locations: ['Surat'] };
  expect(money(offer, { price: '300000', currency: 'USD', capacityKw: '5', projectCategory: 'RESIDENTIAL', location: 'Delhi' }, true))
    .toMatchObject({ reasons: ['CURRENCY','MIN_ORDER','CAPACITY','PROJECT','LOCATION'], eligible: false });
  expect(money(offer,{ price: '600000', capacityKw: '6', projectCategory: 'COMMERCIAL', location: 'SURAT' },true).eligible).toBe(true);
});
test('exclusive expiry', () => {
  expect(calculate(offerFields.parse(base), customerFields.parse({ price: '1' }), new Date(end), true).eligible).toBe(false);
});

const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
db('Discount approval PostgreSQL integration', () => {
  const dealerId = randomUUID();
  const foreignId = randomUUID();
  const scopeId = 'dealer:' + dealerId;
  const foreignScope = 'dealer:' + foreignId;
  const actor = (dealer: string | null, role = UserRole.DEALER_ADMIN): JwtPayload =>
    ({ id: randomUUID(), role, dealerId: dealer, name: 'Test', zoneId: null });
  const creator = actor(dealerId);
  const reviewer = actor(dealerId);
  const reviewer2 = actor(dealerId);
  const foreign = actor(foreignId);
  const denied = actor(null, UserRole.CALLING_STAFF);
  const users = [creator,reviewer,reviewer2,foreign,denied];
  const ids = users.map(u => u.id);
  const previous = { MARKETING_ENABLED: process.env.MARKETING_ENABLED, MARKETING_DEALER_IDS: process.env.MARKETING_DEALER_IDS };
  const api = (method: 'get'|'post'|'patch', path: string, user = creator, scope = scopeId) =>
    request(app)[method]('/api/marketing/' + path).set('Authorization','Bearer ' + generateAccessToken(user)).query({ scopeId: scope });
  const create = (extra = {}) => api('post','discounts').send({ ...base, ...extra });
  const save = async (extra = {}) => (await create(extra).expect(201)).body.data;
  const v = (row: {revision: number; updatedAt: string}) => ({ revision: row.revision, updatedAt: row.updatedAt });
  const submit = async (row: { id: string; revision: number; updatedAt: string }) =>
    (await api('post','discounts/' + row.id + '/submit').send(v(row)).expect(200)).body.data;
  const decision = (id: string, revision: number, user = reviewer, action = 'approve', comments?: string) =>
    api('post','approvals/' + id + '/decision',user).send({ revision, action, comments });
  beforeAll(async () => {
    process.env.MARKETING_ENABLED = 'true';
    process.env.MARKETING_DEALER_IDS = [dealerId,foreignId].join(',');
    await prisma.dealer.createMany({ data: [dealerId,foreignId].map(id => ({
      id, companyName: id, contactName: 'Test', email: id + '@example.invalid', address: 'Test', phone: '0000000000',
    })) });
    await prisma.user.createMany({ data: users.map(({ id, dealerId, role }) => ({
      id, dealerId, role, name: 'Test', email: id + '@example.invalid', password: 'no-login',
    })) });
    await prisma.marketingScope.createMany({ data: [{ id: scopeId,dealerId },{ id: foreignScope,dealerId:foreignId }] });
  },30000);
  afterAll(async () => {
    const where = { scopeId: { in: [scopeId,foreignScope] } };
    await prisma.marketingApproval.deleteMany({ where });
    await prisma.marketingContent.deleteMany({ where });
    await prisma.marketingCampaign.deleteMany({ where });
    await prisma.marketingPromotion.deleteMany({ where });
    await prisma.marketingEvent.deleteMany({ where });
    await prisma.marketingAuditLog.deleteMany({ where });
    await prisma.marketingScope.deleteMany({ where: { id: { in: [scopeId,foreignScope] } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.dealer.deleteMany({ where: { id: { in: [dealerId,foreignId] } } });
    for (const [k,value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[k]; else process.env[k] = value;
    }
    await prisma.$disconnect();
  },30000);
  test('draft code normalization and uniqueness, no status injection', async () => {
    expect(await save({ code: 'sun-6' })).toMatchObject({ status: 'DRAFT', code: 'SUN-6', revision: 1 });
    await create({ code: 'SUN-6' }).expect(409);
    await create({ status: 'APPROVED' }).expect(400);
    await create({ createdBy: reviewer.id }).expect(400);
  });
  test('edit draft with optimistic revision, approval freezes material payload', async () => {
    const row = await save();
    const edited = (await api('patch','discounts/' + row.id).send({ ...v(row), offer: { ...base, name: 'Updated' } }).expect(200)).body.data;
    expect(edited.revision).toBe(2);
    await api('patch','discounts/' + row.id).send({ ...v(row), offer: base }).expect(409);
    await submit(edited);
    await api('patch','discounts/' + row.id).send({ ...v(edited), offer: base }).expect(409);
    await expect(prisma.marketingPromotion.update({ where: { id: row.id }, data: { name: 'tampered' } })).rejects.toThrow();
    await api('post','discounts/' + row.id + '/submit').send(v(edited)).expect(409);
  });
  test('independent exact revision approval, preview, replacement, historical approval', async () => {
    const row = await save({ code: 'ORIGINAL' });
    const approval = await submit(row);
    await decision(approval.id, approval.revision, creator).expect(403);
    await decision(approval.id, approval.revision + 1).expect(409);
    await decision(approval.id, approval.revision).expect(200);
    const approved = (await api('get','discounts/' + row.id).expect(200)).body.data;
    expect(approved.effectiveStatus).toBe('ACTIVE');
    expect((await api('post','discounts/' + row.id + '/preview').send({ customer: { price: '300000' } }).expect(200)).body.data.eligible).toBe(true);
    await api('post','discounts/' + row.id + '/replace').send({ ...v(approved), offer: { ...base, code: 'ORIGINAL' } }).expect(409);
    const replacement = (await api('post','discounts/' + row.id + '/replace').send({ ...v(approved), offer: base }).expect(201)).body.data;
    expect(replacement).toMatchObject({ revision: 2, status: 'DRAFT', approval: null });
    expect(replacement.id).not.toBe(row.id);
    expect((await api('get','approvals/' + approval.id).expect(200)).body.data.status).toBe('APPROVED');
    expect((await api('get','discounts/' + row.id).expect(200)).body.data.status).toBe('ARCHIVED');
  });
  test('reject requires reason and persists exact revision', async () => {
    const row = await save();
    const approval = await submit(row);
    await decision(approval.id, approval.revision, reviewer, 'reject').expect(400);
    await decision(approval.id, approval.revision, reviewer, 'reject','Review required').expect(200);
    expect((await api('get','discounts/' + row.id).expect(200)).body.data).toMatchObject({
      effectiveStatus: 'REJECTED', approval: { comments: 'Review required' },
    });
  });
  test('concurrent reviewers can commit one decision', async () => {
    const approval = await submit(await save());
    const results = await Promise.all([decision(approval.id,approval.revision),decision(approval.id,approval.revision,reviewer2,'reject','No')]);
    expect(results.map(r => r.status).sort()).toEqual([200,409]);
    expect(await prisma.marketingAuditLog.count({ where: { scopeId,entityId:approval.id,action:{ in:['APPROVAL_APPROVED','APPROVAL_REJECTED'] } } })).toBe(1);
  });
  test('cross-scope access, spoofing and disable', async () => {
    const row = await save();
    await api('get','discounts/' + row.id, foreign,foreignScope).expect(404);
    await api('get','discounts/' + row.id, foreign,scopeId).expect(403);
    await api('get','discounts', denied,'company').expect(403);
    const approval = await submit(row);
    await api('post','approvals/' + approval.id + '/decision',foreign,foreignScope).send({ revision: 1,action:'approve' }).expect(404);
    process.env.MARKETING_ENABLED = 'false';
    try { await api('get','discounts').expect(503); } finally { process.env.MARKETING_ENABLED = 'true'; }
  });
  test('event association validates owner, archival and validity interval', async () => {
    const eventDate = new Date().toISOString().slice(0,10);
    const row = (await api('post','events').send({ name:'Test event', category:'PROMOTION', eventDate }).expect(201)).body.data;
    const archived = (await api('post','events').send({ name:'Archived event', category:'PROMOTION', eventDate }).expect(201)).body.data;
    await api('post','events/' + archived.id + '/archive').send({ updatedAt:archived.updatedAt }).expect(200);
    await create({ eventId:archived.id }).expect(409);
    await create({ eventId:randomUUID() }).expect(404);
    await create({ eventId:row.id, startsAt:'2099-01-01T00:00:00Z',expiresAt:'2099-01-02T00:00:00Z' }).expect(409);
    expect(await save({ eventId:row.id })).toMatchObject({ eventId:row.id,event:{ name:'Test event' } });
    await api('post','events/' + row.id + '/archive').send({ updatedAt:row.updatedAt }).expect(409);
  });
  test('expired offer cannot submit, no delivery side effects', async () => {
    const row = await save({ startsAt:'2000-01-01T00:00:00Z',expiresAt:'2000-01-02T00:00:00Z' });
    await api('post','discounts/' + row.id + '/submit').send(v(row)).expect(409);
    expect(await prisma.marketingDelivery.count({ where:{ scopeId } })).toBe(0);
  });
  test('campaign and content foundations use independent decisions', async () => {
    const campaign = await prisma.marketingCampaign.create({ data:{ scopeId, name:'Fixture campaign',createdBy:creator.id } });
    const content = await prisma.marketingContent.create({ data:{ scopeId,campaignId:campaign.id,channel:'EMAIL',createdBy:creator.id,subject:'Test' } });
    for (const [kind,row] of [['campaign',campaign],['content',content]] as const) {
      const approval = (await api('post','approvals/submit').send({ target:kind,targetId:row.id,revision:row.revision,
        updatedAt:row.updatedAt.toISOString() }).expect(200)).body.data;
      await decision(approval.id,approval.revision).expect(200);
    }
    expect(await prisma.marketingContent.findUnique({ where:{id:content.id} })).toMatchObject({ status:'APPROVED' });
    expect(await prisma.marketingCampaign.findUnique({ where:{id:campaign.id} })).toMatchObject({ status:'APPROVED' });
  });
});

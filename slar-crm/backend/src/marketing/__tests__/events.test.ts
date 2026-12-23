import { today, iso } from '../services/calendar';
import { createEvent } from '../services/events';
import request from 'supertest';
import { randomUUID } from 'crypto';
import { JwtPayload, UserRole } from '@slar-crm/shared';
import { app } from '../../index';
import { prisma } from '../../lib/clients';
import { generateAccessToken } from '../../utils/jwt';
import { authorized, Context } from '../services/access';

const database = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const prefix = '/api/marketing';
const dealerA = randomUUID();
const dealerB = randomUUID();

const scopeA = 'dealer:' + dealerA;
const scopeB = 'dealer:' + dealerB;
const actor = (role: UserRole, dealerId: string | null = null): JwtPayload =>
  ({ id: randomUUID(), role, dealerId, name: 'Test', zoneId: null });
const admin = actor(UserRole.ADMIN);
const a = actor(UserRole.DEALER_ADMIN, dealerA);
const b = actor(UserRole.DEALER_ADMIN, dealerB);
const employee = actor(UserRole.CALLING_STAFF);
const people = [admin, a, b, employee];
const bearer = (user: JwtPayload) => 'Bearer ' + generateAccessToken(user);
const get = (path: string, user = a) => request(app).get(prefix + path).set('Authorization', bearer(user));
const provision = (user: JwtPayload) => request(app).post(prefix + '/scopes').set('Authorization', bearer(user));
const access = <T>(fn: (ctx: Context) => Promise<T>) => authorized(a, 'MARKETING_MANAGE', fn);
const dealers = [dealerA, dealerB];
const initial = { enabled: process.env.MARKETING_ENABLED, ids: process.env.MARKETING_DEALER_IDS };

database('Event management on PostgreSQL', () => {
  let createdCompany = false;
  beforeAll(async () => {
    process.env.MARKETING_ENABLED = 'true';
    process.env.MARKETING_DEALER_IDS = dealers.join(',');
    await prisma.dealer.createMany({ data: dealers.map(id => ({
      id, companyName: id, contactName: 'Test', email: id + '@example.invalid', address: 'Test', phone: '0000000000',
    })) });
    await prisma.user.createMany({ data: people.map(({ id, dealerId, role }) => ({
      id, dealerId, role, name: 'Test', email: id + '@example.invalid', password: 'no-login',
    })) });
    if (!await prisma.marketingScope.findUnique({ where: { id: 'company' } })) {
      await provision(admin).expect(201);
      createdCompany = true;
    }
    await provision(a).expect(201);
    await provision(b).expect(201);
  }, 30000);

  afterAll(async () => {
    for (const [key, value] of Object.entries({ MARKETING_ENABLED: initial.enabled, MARKETING_DEALER_IDS: initial.ids })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const ids = people.map(user => user.id);
    await prisma.marketingEvent.deleteMany({ where: { createdBy: { in: ids } } });
    await prisma.marketingAuditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.marketingScope.deleteMany({ where: { id: { in: [scopeA, 'dealer:' + dealerB, ...(createdCompany ? ['company'] : [])] } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.dealer.deleteMany({ where: { id: { in: dealers } } });
    await prisma.$disconnect();
  }, 20000);
  const base = { name: 'Republic Day', category: 'NATIONAL_HOLIDAY', eventDate: '2096-01-26' };
  const create = (body: object, user = a, scopeId = scopeA) => request(app).post(prefix + '/events')
    .set('Authorization', bearer(user)).query({ scopeId }).send(body);
  const patch = (id: string, body: object, user = a, scopeId = scopeA) => request(app).patch(prefix + '/events/' + id)
    .set('Authorization', bearer(user)).query({ scopeId }).send(body);
  const transition = (id: string, updatedAt: string, action = 'archive', user = a, scopeId = scopeA) =>
    request(app).post(prefix + '/events/' + id + '/' + action).set('Authorization', bearer(user)).query({ scopeId }).send({ updatedAt });
  const range = (from: string, to: string, search: string) => get('/calendar').query({ scopeId: scopeA, from, to, search });
  const save = async (extra = {}) => (await create({ ...base, ...extra }).expect(201)).body.data;
  test.each(['false', undefined])('off %s', async flag => {
    if (flag) process.env.MARKETING_ENABLED = flag;
    else delete process.env.MARKETING_ENABLED;
    try {
      await create(base).expect(503);
      await get('/events/upcoming').query({ scopeId: scopeA }).expect(503);
    } finally { process.env.MARKETING_ENABLED = 'true'; }
  });
  test('requires authentication and management', async () => {
    await request(app).get(prefix + '/events').expect(401);
    await create(base, employee, 'company').expect(403);
    await get('/events/bad').query({ scopeId: scopeA }).expect(400);
  });
  test.each([{ name: '' }, { name: 'a'.repeat(121) }, { category: 'SALE' }, { eventDate: '2099-02-29' },
    { startDate: '2096-02-01' }, { endDate: '2096-01-25' }, { timezone: 'Moon/Here' }, { year: 2001 },
    { region: '  ' }, { scopeId: scopeB }, { createdBy: admin.id }, { verifiedBy: admin.id }, { status: 'VERIFIED' },
    { verify: true }, { fixedAnnual: 'true' }, { reminder: 10 }, { name: 'Holi', category: 'FESTIVAL', fixedAnnual: true },
    { name: 'Diwali', category: 'COMPANY', fixedAnnual: true }, { fixedAnnual: true, eventDate: '2096-01-27' }])('rejects %j', async invalid => { await create({ ...base, ...invalid }).expect(400); });
  test('company event and independent owner checks', async () => {
    const company = (await create(base, admin, 'company').expect(201)).body.data;
    const other = (await create(base, b, scopeB).expect(201)).body.data;
    for (const row of [company, other]) {
      await get('/events/' + row.id).query({ scopeId: row.scopeId }).expect(403);
      await get('/events/' + row.id).query({ scopeId: scopeA }).expect(404);
      await patch(row.id, { updatedAt: row.updatedAt, name: 'x' }).expect(404);
      await transition(row.id, row.updatedAt).expect(404);
      await transition(row.id, row.updatedAt, 'restore').expect(404);
      await create(base, a, row.scopeId).expect(403);
      expect(await prisma.marketingAuditLog.count({ where: { entityId: row.id } })).toBe(1);
    }
  });
  test('festival persistence and scoped history lifecycle', async () => {
    const row = await save({ category: 'FESTIVAL', name: 'Manual festival' });
    expect(row).toMatchObject({ createdBy: a.id, scopeId: scopeA, status: 'DRAFT', year: 2096, timezone: 'Asia/Kolkata' });
    const first = await get('/events/' + row.id).query({ scopeId: scopeA }).expect(200);
    expect(first.body.data.eventDate).toBe(base.eventDate);
    const updated = (await patch(row.id, { updatedAt: row.updatedAt, verify: true, dateSource: 'Synthetic calendar' }).expect(200)).body.data;
    expect(updated).toMatchObject({ status: 'VERIFIED', verifiedBy: a.id });
    await patch(row.id, { updatedAt: row.updatedAt, name: 'stale' }).expect(409);
    await transition(row.id, updated.updatedAt, 'restore').expect(409);
    const closed = (await transition(row.id, updated.updatedAt).expect(200)).body.data;
    await transition(row.id, closed.updatedAt).expect(409);
    await patch(row.id, { updatedAt: closed.updatedAt, name: 'archived' }).expect(409);
    expect((await transition(row.id, closed.updatedAt, 'restore').expect(200)).body.data.status).toBe('DRAFT');
    const q = { scopeId: scopeA, includeEvents: 'true' };
    const logs = (await get('/audit-logs').query(q).expect(200)).body.data.items;
    expect(JSON.stringify(logs)).not.toContain('Synthetic calendar');
    expect(logs).toEqual(expect.arrayContaining(['EVENT_CREATED','EVENT_UPDATED','EVENT_ARCHIVED','EVENT_RESTORED',
      'EVENT_VERIFICATION_CHANGED'].map(action => expect.objectContaining({ action, actorId: a.id, entityId: row.id }))));
    await get('/audit-logs', b).query(q).expect(403);
  });
  test('monthly weekly annual and spanning year boundaries', async () => {
    const row = await save({ name: 'Winter open house', category: 'PROMOTION', region: 'North',
      eventDate: '2096-12-31', endDate: '2097-01-02' });
    for (const to of ['2097-01-07','2097-01-31','2097-12-31']) {
      const res = await range('2097-01-01', to, 'winter').query({ region: 'north', category: 'PROMOTION' }).expect(200);
      expect(res.body.data.items).toMatchObject([{ id: row.id, start: '2096-12-31', end: '2097-01-02' }]);
    }
    expect((await range('2097-01-03','2097-01-31','winter')).body.data.total).toBe(0);
  });
  test('fixed annual projection preserves January 26 without duplicate rows', async () => {
    const row = await save({ fixedAnnual: true });
    for (let i=0;i<2;i++) {
      const q = await range('2097-01-01','2097-12-31','Republic').expect(200);
      expect(q.body.data.items).toMatchObject([{ id: row.id, on: '2097-01-26', eventDate: '2096-01-26' }]);
    }
    expect((await range('2095-01-01','2095-12-31','Republic')).body.data.total).toBe(0);
  });
  test('leap days skip nonleap years including century and past series cannot move', async () => {
    const row = await save({ name: 'Leap anniversary', category: 'COMPANY', fixedAnnual: true, eventDate: '2000-02-29' });
    expect((await range('2100-01-01','2100-12-31','Leap')).body.data.total).toBe(0);
    expect((await range('2104-01-01','2104-12-31','Leap')).body.data.items[0].on).toBe('2104-02-29');
    await patch(row.id, { updatedAt: row.updatedAt, fixedAnnual: false }).expect(409);
  });
  test('business date ignores host timezone', () => {
    const now = new Date('2096-01-25T18:30:00Z');
    expect(today('Asia/Kolkata', now)).toBe('2096-01-26');
    expect(today('America/New_York', now)).toBe('2096-01-25');
  });
  test('upcoming excludes past and archived', async () => {
    const row = await save({ name: 'Upcoming test', eventDate: iso(new Date(Date.now()+86400000)) });
    await save({ name: 'Upcoming past', eventDate: '2000-01-01' });
    const upcoming = () => get('/events/upcoming').query({ scopeId: scopeA, search: 'Upcoming' }).expect(200);
    expect((await upcoming()).body.data.total).toBe(1);
    await transition(row.id, row.updatedAt).expect(200);
    expect((await upcoming()).body.data.total).toBe(0);
  });
  test('transactions roll back event and audit', async () => {
    const count = () => prisma.marketingAuditLog.count({ where: { scopeId: scopeA } });
    const n = await count();
    await expect(access(async ctx => {
      await createEvent(ctx, scopeA, { ...base, name: 'Rollback' });
      throw Error('rollback');
    })).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(await count()).toBe(n);
    expect(await prisma.marketingEvent.count({ where: { scopeId: scopeA, name: 'Rollback' } })).toBe(0);
  });
  test('competing changes cannot both commit', async () => {
    const row = await save();
    const results = await Promise.all(['One','Two'].map(name => patch(row.id, { updatedAt: row.updatedAt, name })));
    expect(results.map(r => r.status).sort()).toEqual([200,409]);
  });
  test('linked campaign blocks mutation and no financial or delivery records change', async () => {
    const counts = () => Promise.all([prisma.customer.count(), prisma.invoice.count(), prisma.payment.count(),
      prisma.marketingDelivery.count(), prisma.campaign.count()]);
    const before = await counts();
    const row = await save({ category: 'PROMOTION' });
    const campaign = await prisma.marketingCampaign.create({ data: { scopeId: scopeA, eventId: row.id, name: 'Link', createdBy: a.id } });
    try { await transition(row.id, row.updatedAt).expect(409); }
    finally { await prisma.marketingCampaign.delete({ where: { id: campaign.id } }); }
    expect(await counts()).toEqual(before);
  });
});

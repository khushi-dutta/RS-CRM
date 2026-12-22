process.env.JWT_SECRET = 'test-jwt-secret-phase7';
process.env.DISABLE_REDIS = 'true';

import { UserRole } from '@slar-crm/shared';

/** A small stand-in for the database: rows in memory, with the filters these tests need. */
const db: Record<string, any[]> = {};
const rows = (model: string) => (db[model] ??= []);

const num = (v: any) => (v instanceof Date ? v.getTime() : v);
const matches = (row: any, where: any = {}): boolean =>
  Object.entries(where).every(([key, want]: [string, any]) => {
    if (want === undefined) return true;
    if (key === 'OR') return want.some((w: any) => matches(row, w));
    if (key === 'AND') return want.every((w: any) => matches(row, w));
    if (key === 'lead' || key === 'customer') {
      const related = rows(key).find((r) => r.id === row[`${key}Id`]);
      return !!related && matches(related, want);
    }
    const have = row[key] ?? null;
    if (want === null || typeof want !== 'object' || want instanceof Date) return num(have) === num(want);
    return Object.entries(want).every(([op, v]: [string, any]) => {
      switch (op) {
        case 'in': return v.includes(have);
        case 'notIn': return !v.includes(have);
        case 'not': return have !== v;
        case 'gt': return num(have) > num(v);
        case 'gte': return num(have) >= num(v);
        case 'lt': return num(have) < num(v);
        case 'lte': return num(have) <= num(v);
        case 'startsWith': return String(have).startsWith(v);
        default: throw new Error(`The stand-in database does not know the filter "${op}"`);
      }
    });
  });

let nextId = 0;
const insert = (model: string, data: any) => {
  const defaults = model === 'visit' ? { status: 'SCHEDULED' } : {};
  const row = { id: `${model}-${++nextId}`, createdAt: new Date(), ...defaults, ...data };
  rows(model).push(row);
  return row;
};
const model = (name: string) => ({
  findFirst: async ({ where }: any = {}) => rows(name).find((r) => matches(r, where)) ?? null,
  findUnique: async ({ where }: any) => rows(name).find((r) => matches(r, where)) ?? null,
  findMany: async ({ where }: any = {}) => rows(name).filter((r) => matches(r, where)).map((r) => ({ ...r })),
  count: async ({ where }: any = {}) => rows(name).filter((r) => matches(r, where)).length,
  create: async ({ data }: any) => insert(name, data),
  createMany: async ({ data }: any) => ({ count: data.map((d: any) => insert(name, d)).length }),
  update: async ({ where, data }: any) => {
    const row = rows(name).find((r) => matches(r, where));
    for (const [key, v] of Object.entries<any>(data)) {
      if (v === undefined) continue;
      row[key] = v?.decrement !== undefined ? row[key] - v.decrement : v?.increment !== undefined ? row[key] + v.increment : v;
    }
    return { ...row };
  },
  aggregate: async ({ where, _sum }: any) => {
    const found = rows(name).filter((r) => matches(r, where));
    return { _sum: Object.fromEntries(Object.keys(_sum).map((k) => [k, found.reduce((sum, r) => sum + r[k], 0)])) };
  },
  groupBy: async ({ by: [key], where }: any) => {
    const counts = new Map<string, number>();
    for (const r of rows(name).filter((x) => matches(x, where))) counts.set(r[key], (counts.get(r[key]) ?? 0) + 1);
    return [...counts].map(([value, n]) => ({ [key]: value, _count: { _all: n } }));
  },
  updateMany: async ({ where, data }: any) => {
    const found = rows(name).filter((r) => matches(r, where));
    found.forEach((r) => Object.assign(r, data));
    return { count: found.length };
  },
  upsert: async ({ where, create, update }: any) => {
    const found = rows(name).find((r) => matches(r, where));
    return found ? Object.assign(found, update) : insert(name, create);
  },
});
const mockPrisma: any = new Proxy({}, {
  get: (_t, name: string) => (name === '$transaction' ? async (run: any) => run(mockPrisma) : model(name)),
});

jest.mock('../lib/clients', () => ({ prisma: mockPrisma, redis: null, redisAvailable: false }));
jest.mock('../lib/socket', () => ({ getIO: () => { throw new Error('offline'); } }));
jest.mock('../utils/geo', () => ({ haversineDistance: () => 0, getAddressCoordinates: async () => ({ lat: 1, lng: 1 }) }));
jest.mock('../utils/s3', () => ({ uploadBufferToS3: async () => 'file', uploadBase64ToS3: async () => 'file', signedFileUrl: async () => 'file' }));
jest.mock('../services/invoice.service', () => ({ generateInvoicePDF: async () => Buffer.from('') }));
jest.mock('../services/agreement.service', () => ({ generateAgreementPDF: async () => Buffer.from('') }));

import * as visits from '../controllers/visit.controller';
import * as leads from '../controllers/lead.controller';
import { convertToLead } from '../controllers/rawLead.controller';
import { assignDocumentation } from '../controllers/customer.controller';
import { getReceivables } from '../controllers/finance.controller';
import { recordRefund, updatePayment } from '../controllers/payment.controller';
import { cancelCustomer, completeInstallation, confirmDispatchDelivery } from '../services/fulfilment.service';
import { getRevenue } from '../services/project-head.service';
import visitRoutes from '../routes/visit.routes';
import { closeDeal } from '../services/deal.service';
import { escalationEngineService } from '../services/escalation-engine.service';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
// Noon in India, so "earlier today" and "later today" are always the same day
const NOON = new Date('2026-06-15T06:30:00Z');
const fromNow = (ms: number) => new Date(NOON.getTime() + ms);

const sales = { id: 's1', role: UserRole.SALESPERSON, dealerId: null } as any;
const admin = { id: 'a1', role: UserRole.ADMIN, dealerId: null } as any;
const head = { id: 'ph', role: UserRole.PROJECT_HEAD, dealerId: null } as any;

const call = async (handler: any, req: any) => {
  const out: any = { status: 200 };
  const res: any = {
    status: (code: number) => { out.status = code; return res; },
    json: (body: any) => { out.body = body; return res; },
  };
  await handler({ params: {}, query: {}, body: {}, headers: {}, ...req }, res, (err: any) => {
    out.status = err.statusCode ?? 500;
    out.code = err.code;
    out.error = err;
  });
  return out;
};
const statusOf = (id: string) => rows('visit').find((v) => v.id === id).status;
const told = (userId: string) => rows('notification').filter((n) => n.userId === userId).map((n) => n.title);

beforeEach(() => {
  jest.useFakeTimers({ now: NOON, doNotFake: ['setImmediate', 'setTimeout', 'nextTick'] });
  for (const key of Object.keys(db)) delete db[key];
  for (const [id, role, dealerId] of [
    ['s1', 'SALESPERSON', null], ['s2', 'SALESPERSON', null], ['a1', 'ADMIN', null], ['ph', 'PROJECT_HEAD', null],
    ['doc1', 'DOCUMENTATION', null], ['wh1', 'WAREHOUSE', null],
  ] as const) insert('user', { id, role, dealerId, name: id, email: `${id}@test.local`, isActive: true, zoneId: 'z1' });
  insert('zone', { id: 'z1', name: 'North' });
  insert('lead', {
    id: 'l1', leadCode: 'LEAD-1', name: 'Rohan', phone: '9811223344', status: 'NEGOTIATION', assignedSalesperson: 's1',
    dealerId: null, customerId: null, address: 'B-12', city: 'Delhi', lat: 1, lng: 1, zoneId: 'z1',
  });
});
afterEach(() => jest.useRealTimers());

const visit = (id: string, at: Date, more: any = {}) =>
  insert('visit', { id, leadId: 'l1', customerId: null, assignedTo: 's1', status: 'SCHEDULED', visitType: 'SALES_VISIT', scheduledAt: at, ...more });

describe('visits of a lead that was won or lost', () => {
  const seedVisits = () => {
    visit('on-site', fromNow(-HOUR), { status: 'CHECKED_IN' });
    visit('due-today', fromNow(-HOUR));
    visit('tomorrow', fromNow(DAY), { assignedTo: 's2' });
    visit('last-week', fromNow(-7 * DAY));
    visit('other-lead', fromNow(DAY), { leadId: 'l2' });
  };

  test('closing the deal ends the visit under way, cancels booked ones, and leaves one that can still be finished', async () => {
    seedVisits();
    insert('systemSetting', { key: 'COMPANY_PROFILE', value: JSON.stringify({
      name: 'T', address: 'A', gstin: '07AAACS1234F1Z5', pan: 'AAACS1234F', phone: '9876543210', email: 'a@b.in',
      bankName: 'B', accountNo: '1234567890', ifsc: 'HDFC0000123', upiId: 'a@b',
    }) });
    insert('solarProposal', {
      id: 'p1', leadId: 'l1', status: 'SENT', systemSizeKw: 5.5, panelBrand: 'W', panelModel: 'W-550', panelCount: 10, panelWattage: 550,
      inverterBrand: 'G', inverterModel: 'M', inverterCapacity: 5, totalCost: 278000, subsidyAmount: 78000, netCost: 200000, subsidyScheme: 'PM_SURYA_GHAR',
    });
    const result = await closeDeal(sales, 'l1', 'p1');

    expect(result.completedVisits).toBe(1);
    expect(result.customer).not.toHaveProperty('aadhaarNumber');
    expect(['on-site', 'due-today', 'tomorrow', 'last-week', 'other-lead'].map(statusOf))
      .toEqual(['COMPLETED', 'SCHEDULED', 'CANCELLED', 'CANCELLED', 'SCHEDULED']);
    expect(told('s2')).toEqual(['Visit cancelled']);
    expect(told('s1')).toEqual([]);

    // The one still open used to be stuck: no outcome could be recorded and it could not be completed
    const done = await call(visits.completeVisit, { user: sales, params: { id: 'due-today' } });
    expect(done.status).toBe(200);
    expect(statusOf('due-today')).toBe('COMPLETED');
  });

  test('a lead that is still open needs an outcome before its visit ends', async () => {
    visit('v1', fromNow(-HOUR), { status: 'CHECKED_IN' });
    const res = await call(visits.completeVisit, { user: sales, params: { id: 'v1' } });
    expect(res.code).toBe('OUTCOME_REQUIRED');
  });

  test('marking a lead lost cancels its booked visits but not the one the salesperson is on', async () => {
    seedVisits();
    const res = await call(leads.updateLead, { user: sales, params: { id: 'l1' }, body: { status: 'LOST', lostReason: 'Too expensive' } });
    expect(res.status).toBe(200);
    expect(['on-site', 'due-today', 'tomorrow', 'last-week', 'other-lead'].map(statusOf))
      .toEqual(['CHECKED_IN', 'SCHEDULED', 'CANCELLED', 'CANCELLED', 'SCHEDULED']);
  });

  test('a visit that ends with "not interested" cancels the later ones', async () => {
    seedVisits();
    const res = await call(visits.recordVisitOutcome, { user: sales, params: { id: 'on-site' }, body: { outcome: 'NOT_INTERESTED', lostReason: 'No roof' } });
    expect(res.status).toBe(200);
    expect(statusOf('on-site')).toBe('COMPLETED');
    expect(statusOf('tomorrow')).toBe('CANCELLED');
  });
});

describe('notifications are saved, also for somebody who is offline', () => {
  test('converting a raw lead tells the salesperson', async () => {
    insert('rawLead', { id: 'r1', name: 'Asha', phone: '9811000000', status: 'INTERESTED', dealerId: null });
    const res = await call(convertToLead, { user: { id: 'c1', role: 'CALLING_STAFF' }, params: { id: 'r1' }, body: { assignedSalesperson: 's1', zoneId: 'z1' } });
    expect(res.status).toBe(201);
    expect(rows('notification')).toEqual([expect.objectContaining({ userId: 's1', type: 'NEW_LEAD_ASSIGNED', entityType: 'LEAD', entityId: res.body.data.id })]);
  });

  test('a lead added directly tells its salesperson, but not one who added it themselves', async () => {
    expect((await call(leads.createLead, { user: admin, body: { name: 'A', phone: '9811000001', assignedSalesperson: 's2' } })).status).toBe(201);
    expect(told('s2')).toEqual(['New lead for you']);
    expect((await call(leads.createLead, { user: sales, body: { name: 'B', phone: '9811000002' } })).status).toBe(201);
    expect(told('s1')).toEqual([]);
  });

  test('an uploaded file gives each salesperson one notification', async () => {
    const file = { originalname: 'leads.csv', buffer: Buffer.from('name,phone,assignedSalesperson\nA,9811000003,s1\nB,9811000004,s1\nC,9811000005,s2\n') };
    const res = await call(leads.bulkUploadLeads, { user: admin, file });
    expect(res.body.data).toEqual({ inserted: 3, errors: [] });
    expect(told('s1')).toEqual(['2 new leads for you']);
    expect(told('s2')).toEqual(['New lead for you']);
  });

  test('booking, moving and cancelling a visit tell the person who goes, not the one who did it', async () => {
    const booked = await call(visits.scheduleVisit, { user: admin, body: { leadId: 'l1', visitType: 'SALES_VISIT', scheduledAt: fromNow(DAY).toISOString() } });
    expect(booked.status).toBe(201);
    const id = booked.body.data.id;
    await call(visits.rescheduleVisit, { user: admin, params: { id }, body: { scheduledAt: fromNow(2 * DAY).toISOString() } });
    await call(visits.cancelVisit, { user: admin, params: { id } });
    expect(told('s1')).toEqual(['New Visit Assigned', 'Visit moved', 'Visit cancelled']);

    visit('own', fromNow(DAY));
    await call(visits.cancelVisit, { user: sales, params: { id: 'own' } });
    expect(rows('notification')).toHaveLength(3);
  });
});

describe('escalations somebody resolved', () => {
  const overdue = (days: number) => {
    const task = insert('task', { id: 't1', title: 'Call', status: 'TODO', assignedTo: 's1', dueDate: fromNow(-days * DAY) });
    task.assignee = { id: 's1', dealerId: null };
    return task;
  };
  const resolved = (at: Date, escalationLevel: number) =>
    insert('escalationLog', { taskId: 't1', status: 'RESOLVED', triggeredAt: at, escalationLevel });

  test('do not come back at the same level, even days later', async () => {
    overdue(3);
    expect(await escalationEngineService.checkOverdueTasks()).toHaveLength(1);
    rows('escalationLog')[0].status = 'RESOLVED';
    expect(await escalationEngineService.checkOverdueTasks()).toHaveLength(0);
    rows('escalationLog')[0].triggeredAt = fromNow(-2 * DAY);
    expect(await escalationEngineService.checkOverdueTasks()).toHaveLength(0);
  });

  test('still go up a level when the task gets later', async () => {
    overdue(5);
    resolved(fromNow(-2 * DAY), 1);
    expect(await escalationEngineService.checkOverdueTasks()).toEqual([expect.objectContaining({ escalationLevel: 2 })]);
  });

  test('start again when a new due date is missed too', async () => {
    overdue(3);
    resolved(fromNow(-10 * DAY), 2);
    expect(await escalationEngineService.checkOverdueTasks()).toHaveLength(1);
  });
});

describe('access', () => {
  test('an installer or salesperson cannot list somebody else\'s visits; an admin can filter', async () => {
    visit('mine', fromNow(DAY), { assignedTo: 'i1' });
    visit('theirs', fromNow(DAY), { assignedTo: 's2' });
    const list = async (user: any) =>
      (await call(visits.listVisits, { user, query: { assignedTo: 's2' } })).body.data.map((v: any) => v.id);
    expect(await list({ id: 'i1', role: 'INSTALLATION' })).toEqual(['mine']);
    expect(await list(admin)).toEqual(['theirs']);
  });

  test.each(['WAREHOUSE', 'ACCOUNTANT', 'DOCUMENTATION', 'INSTALLATION', 'SALESPERSON'])('%s sees only their own visits in the list, the calendar and by id', async (role) => {
    visit('mine', fromNow(DAY), { assignedTo: 'me' });
    visit('theirs', fromNow(DAY), { assignedTo: 's2' });
    const user = { id: 'me', role, dealerId: null };
    const ids = (res: any) => res.body.data.map((v: any) => v.id);
    expect(ids(await call(visits.listVisits, { user }))).toEqual(['mine']);
    expect(ids(await call(visits.listVisits, { user, query: { assignedTo: 's2' } }))).toEqual(['mine']);
    expect(ids(await call(visits.getCalendar, { user }))).toEqual(['mine']);
    expect((await call(visits.getVisit, { user, params: { id: 'theirs' } })).status).toBe(404);
  });

  test.each(['ADMIN', 'PROJECT_HEAD', 'CALLING_STAFF'])('%s still sees every visit', async (role) => {
    visit('one', fromNow(DAY));
    visit('two', fromNow(DAY), { assignedTo: 's2' });
    expect((await call(visits.listVisits, { user: { id: 'me', role, dealerId: null } })).body.data).toHaveLength(2);
  });

  describe('assigning a documentation officer', () => {
    const assign = (user: any, officer: unknown) =>
      call(assignDocumentation, { user, params: { id: 'c1' }, body: { documentationOfficerId: officer } });
    beforeEach(() => insert('customer', { id: 'c1', name: 'N', customerCode: 'C-1', dealerId: null, aadhaarNumber: 'secret', assignedDocumentation: null }));

    test('works for a real officer and keeps the Aadhaar number out of the answer', async () => {
      const res = await assign(head, 'doc1');
      expect(res.status).toBe(200);
      expect(res.body.data.assignedDocumentation).toBe('doc1');
      expect(res.body.data).not.toHaveProperty('aadhaarNumber');
      expect(told('doc1')).toEqual(['Customer Assigned']);
    });

    test('refuses the wrong role, a missing person, another dealer and a cancelled customer', async () => {
      expect((await assign(head, 'wh1')).code).toBe('INVALID_ASSIGNEE');
      expect((await assign(head, undefined)).code).toBe('INVALID_ASSIGNMENT');
      expect((await assign({ ...head, dealerId: 'd2' }, 'doc1')).status).toBe(404);
      insert('systemSetting', { key: 'CANCELLED_CUSTOMER_c1', value: '{}' });
      expect((await assign(head, 'doc1')).code).toBe('CUSTOMER_CANCELLED');
      expect(rows('customer')[0].assignedDocumentation).toBeNull();
    });
  });

  test('a visit and the receivables do not carry the Aadhaar number', async () => {
    const customer = insert('customer', { id: 'c1', name: 'N', aadhaarNumber: 'secret' });
    visit('v1', fromNow(DAY), { leadId: null, customerId: 'c1', customer });
    const one = await call(visits.getVisit, { user: admin, params: { id: 'v1' } });
    expect(one.body.data.customer).toEqual({ id: 'c1', name: 'N', createdAt: expect.any(Date) });

    insert('invoice', { id: 'i1', customerId: 'c1', status: 'SENT', dueAmount: 10, dueDate: fromNow(-DAY), customer });
    const owed = await call(getReceivables, { user: admin });
    expect(JSON.stringify(owed.body)).toContain('"i1"');
    expect(JSON.stringify(owed.body)).not.toContain('secret');
  });
});

describe('editing and sharing out leads', () => {
  const edit = (phone: string) => call(leads.updateLead, { user: sales, params: { id: 'l1' }, body: { phone, city: 'Agra' } });
  const phoneOf = () => rows('lead').find((l) => l.id === 'l1').phone;

  test('a changed phone has to be valid and unused, in any way of writing it', async () => {
    insert('lead', { id: 'l2', phone: '+919811000001', dealerId: null, assignedSalesperson: 's2' });
    insert('customer', { id: 'c2', leadId: null, phone: '9811000002', dealerId: null });
    insert('rawLead', { id: 'r3', phone: '9811000003', dealerId: null });
    insert('lead', { id: 'l4', phone: '9811000004', dealerId: 'd2', assignedSalesperson: 'x' });
    expect((await edit('98765 4x')).code).toBe('VALIDATION_ERROR');
    for (const taken of ['98110 00001', '9811000002', '9811000003']) expect((await edit(taken)).code).toBe('DUPLICATE');
    expect(phoneOf()).toBe('9811223344');
    expect((await edit('98110-00004')).status).toBe(200); // another dealer's lead does not count
    expect(phoneOf()).toBe('9811000004');
  });

  test('its own raw lead and customer are no duplicates, and an old bad number does not block other changes', async () => {
    const lead = rows('lead')[0];
    lead.rawLeadId = 'r1';
    insert('rawLead', { id: 'r1', phone: '9811000009', dealerId: null });
    insert('customer', { id: 'c1', leadId: 'l1', phone: '9811000009', dealerId: null });
    expect((await edit('9811000009')).status).toBe(200);
    lead.phone = '12345';
    expect((await edit('12345')).status).toBe(200);
    expect(phoneOf()).toBe('12345');
  });

  test('a lead without a chosen salesperson goes to the one with the fewest open leads', async () => {
    insert('lead', { id: 'won', status: 'WON', assignedSalesperson: 's2' });
    const add = async (phone: string) => (await call(leads.createLead, { user: admin, body: { name: 'A', phone } })).body.data.assignedSalesperson;
    expect([await add('9822000001'), await add('9822000002'), await add('9822000003')]).toEqual(['s2', 's1', 's2']);
  });
});

describe('delivery problems', () => {
  const installer = { id: 'i1', role: UserRole.INSTALLATION, dealerId: null } as any;
  const checks = ['structures', 'panels', 'wiring', 'inverter', 'testing', 'demo'];
  beforeEach(() => {
    const customer = insert('customer', { id: 'c1', name: 'N', customerCode: 'C-1', dealerId: null, status: 'ACTIVE', assignedInstallation: 'i1' });
    insert('bOMItem', { customerId: 'c1', sku: 'INV', status: 'DISPATCHED' });
    insert('dispatch', { id: 'd1', customerId: 'c1', customer, status: 'DISPATCHED', items: [{ itemName: 'Inverter', sku: 'INV', quantity: 1, unit: 'Nos' }], notes: null });
  });

  test('one that is only described holds the installation until the delivery is confirmed', async () => {
    await confirmDispatchDelivery(installer, 'd1', { delivered: false, notes: 'Inverter is broken' });
    await expect(completeInstallation(installer, 'c1', { checks })).rejects.toMatchObject({ code: 'SHORTAGE_OPEN' });
    await confirmDispatchDelivery(installer, 'd1', { delivered: true });
    await expect(completeInstallation(installer, 'c1', { checks })).resolves.toMatchObject({ id: 'c1' });
  });

  test('choosing the part sends it back to the warehouse', async () => {
    await confirmDispatchDelivery(installer, 'd1', { delivered: false, missingItems: ['Inverter (1 Nos)'] });
    expect(rows('bOMItem')[0].status).toBe('PENDING');
    await expect(completeInstallation(installer, 'c1', { checks })).rejects.toMatchObject({ code: 'MATERIAL_PENDING' });
  });

  test('cannot be reported once the system is installed', async () => {
    rows('customer')[0].status = 'INSTALLATION_DONE';
    await expect(confirmDispatchDelivery(installer, 'd1', { delivered: false, notes: 'x' })).rejects.toMatchObject({ code: 'ALREADY_INSTALLED' });
  });
});

describe('refunds of cancelled customers', () => {
  const accountant = { id: 'acc', role: UserRole.ACCOUNTANT, dealerId: null } as any;
  const refund = (amount: unknown, user = accountant) => call(recordRefund, { user, body: { customerId: 'c1', amount, mode: 'NEFT' } });
  beforeEach(() => {
    insert('user', { id: 'acc', role: 'ACCOUNTANT', dealerId: null, name: 'acc', isActive: true });
    insert('customer', { id: 'c1', name: 'N', customerCode: 'C-1', dealerId: null, status: 'ACTIVE', assignedSalesperson: 's1' });
    insert('customer', { id: 'c2', name: 'M', customerCode: 'C-2', dealerId: null, status: 'ACTIVE', assignedSalesperson: 's1' });
    insert('invoice', { id: 'inv1', customerId: 'c1', status: 'PARTIAL', totalAmount: 1000, paidAmount: 500, dueAmount: 500 });
    insert('invoice', { id: 'inv2', customerId: 'c2', status: 'PARTIAL', totalAmount: 900, paidAmount: 300, dueAmount: 600 });
    insert('payment', { id: 'pay1', customerId: 'c1', invoiceId: 'inv1', amount: 500 });
  });

  test('are recorded as money paid back, never more than was approved', async () => {
    expect((await refund(100)).code).toBe('NOT_CANCELLED');
    await cancelCustomer(admin, 'c1', { reason: 'Moved', refundAmount: 400 });
    expect(told('acc')).toEqual(['Customer Cancelled', 'Refund to Pay']);

    expect((await refund(100, sales)).status).toBe(403);
    expect((await refund(0)).status).toBe(400);
    expect((await refund(401)).code).toBe('EXCEEDS_REFUND');
    expect((await refund(150)).body.data).toEqual({ customerId: 'c1', refunded: 150, left: 250 });
    expect((await refund(251)).code).toBe('EXCEEDS_REFUND');
    expect((await refund(250)).status).toBe(201);
    expect((await refund(1)).code).toBe('EXCEEDS_REFUND');

    expect(rows('payment').reduce((sum, p) => sum + p.amount, 0)).toBe(100);
    expect(rows('invoice')[0].paidAmount).toBe(100);
    const edited = await call(updatePayment, { user: admin, params: { id: rows('payment')[1].id }, body: { amount: 5 } });
    expect(edited.code).toBe('IS_REFUND');
  });

  test('a cancelled customer no longer counts as revenue', async () => {
    expect(await getRevenue(head)).toMatchObject({ invoiced: 1900, collected: 800 });
    await cancelCustomer(admin, 'c1', { reason: 'Moved' });
    expect(await getRevenue(head)).toMatchObject({ invoiced: 900, collected: 300 });
  });
});

test('a project head may move and cancel visits', async () => {
  for (const method of ['patch', 'delete']) {
    const route = (visitRoutes as any).stack.find((l: any) => l.route?.path === '/:id' && l.route.methods[method]).route;
    const next = jest.fn();
    route.stack[0].handle({ user: head }, {}, next);
    expect(next).toHaveBeenCalledWith();
  }
});

test('only the sales roles get the sales dashboard figures', async () => {
  const route = (visitRoutes as any).stack.find((l: any) => l.route?.path === '/dashboard-stats').route;
  const guard = async (role: string) => {
    const next = jest.fn();
    const { status } = await call((req: any, res: any) => route.stack[0].handle(req, res, next), { user: { id: 'me', role, dealerId: null } });
    return next.mock.calls.length ? 'allowed' : status;
  };
  for (const role of ['ADMIN', 'PROJECT_HEAD', 'CALLING_STAFF', 'SALESPERSON', 'DEALER_ADMIN', 'DEALER_STAFF']) expect(await guard(role)).toBe('allowed');
  for (const role of ['WAREHOUSE', 'ACCOUNTANT', 'DOCUMENTATION', 'INSTALLATION']) expect(await guard(role)).toBe(403);
});

describe('escalation rules', () => {
  const rule = { daysOverdueThreshold: 6, escalationLevel: 1, notifyChannels: ['IN_APP'], deduplicationWindowHours: 24 };

  test('are kept in the database and used by the next check', async () => {
    await escalationEngineService.updateRules([rule], 'a1');
    expect(JSON.parse(rows('systemSetting')[0].value)).toEqual([rule]);
    expect(await escalationEngineService.getRules()).toEqual([rule]);
    const task = insert('task', { id: 't1', title: 'Call', status: 'TODO', assignedTo: 's1', dueDate: fromNow(-5 * DAY) });
    task.assignee = { id: 's1', dealerId: null };
    expect(await escalationEngineService.checkOverdueTasks()).toHaveLength(0);
    task.dueDate = fromNow(-7 * DAY);
    expect(await escalationEngineService.checkOverdueTasks()).toHaveLength(1);
  });

  test('that make no sense are refused, and an unreadable setting falls back to the defaults', async () => {
    for (const bad of [undefined, [], [null], [{ ...rule, daysOverdueThreshold: 0 }], [{ ...rule, escalationLevel: 3 }], [{ ...rule, notifyChannels: ['SMS'] }], [rule, rule]]) {
      await expect(escalationEngineService.updateRules(bad)).rejects.toMatchObject({ statusCode: 400 });
    }
    insert('systemSetting', { key: 'ESCALATION_RULES', value: 'broken' });
    expect(await escalationEngineService.getRules()).toHaveLength(2);
  });
});

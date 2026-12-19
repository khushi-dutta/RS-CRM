process.env.JWT_SECRET = 'test-jwt-secret-phase2';
process.env.DISABLE_REDIS = 'true';

import request from 'supertest';
import express from 'express';

const users = new Map<string, any>();
const dealers = new Map<string, any>();
const zones = new Map<string, any>();
const tasks = new Map<string, any>();
const travelLogs = new Map<string, any>();
const holidays = new Map<string, any>();
const invoices = new Map<string, any>();
const customers = new Map<string, any>();
const notifications: any[] = [];
const settings = new Map<string, any>();
const hierarchies = new Map<string, any>();
const escalations: any[] = [];
const stockItems: any[] = [];

const mockPrisma: any = {
  $use: jest.fn(),
  $transaction: jest.fn(async (fn: any) => fn(mockPrisma)),
  $queryRaw: jest.fn(async () => stockItems.filter((s) => s.quantity <= s.lowStockThreshold)),
  user: {
    findUnique: jest.fn(async ({ where, select }: any) => {
      let found: any = null;
      if (where.id) found = users.get(where.id) || null;
      else if (where.email) found = Array.from(users.values()).find((u) => u.email === where.email) || null;
      if (!found) return null;
      if (!select) return { ...found };
      const out: any = {};
      for (const k of Object.keys(select)) if (select[k]) out[k] = found[k];
      return out;
    }),
    findFirst: jest.fn(async ({ where, select }: any = {}) => {
      const list = Array.from(users.values()).filter((u) => {
        if (where?.role && u.role !== where.role) return false;
        if (where?.isActive !== undefined && u.isActive !== where.isActive) return false;
        if (where?.dealerId !== undefined && u.dealerId !== where.dealerId) return false;
        return true;
      });
      const found = list[0] || null;
      if (!found) return null;
      if (!select) return { ...found };
      const out: any = {};
      for (const k of Object.keys(select)) if (select[k]) out[k] = found[k];
      return out;
    }),
    findMany: jest.fn(async ({ where, select }: any = {}) => {
      const list = Array.from(users.values()).filter((u) => {
        if (where?.isActive !== undefined && u.isActive !== where.isActive) return false;
        if (where?.dealerId !== undefined && u.dealerId !== where.dealerId) return false;
        if (where?.role) {
          if (typeof where.role === 'string' && u.role !== where.role) return false;
          if (where.role.in && !where.role.in.includes(u.role)) return false;
        }
        if (where?.id?.in && !where.id.in.includes(u.id)) return false;
        return true;
      });
      if (!select) return list.map((u) => ({ ...u }));
      return list.map((u) => {
        const out: any = {};
        for (const k of Object.keys(select)) if (select[k]) out[k] = u[k];
        return out;
      });
    }),
    create: jest.fn(async ({ data }: any) => {
      const u = { id: `user-${users.size + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
      users.set(u.id, u);
      return {
        ...u,
        zone: u.zoneId ? zones.get(u.zoneId) || null : null,
        dealer: u.dealerId ? dealers.get(u.dealerId) || null : null,
      };
    }),
  },
  dealer: {
    findUnique: jest.fn(async ({ where }: any) => dealers.get(where.id) || null),
  },
  zone: {
    findUnique: jest.fn(async ({ where }: any) => zones.get(where.id) || null),
  },
  systemSetting: {
    findUnique: jest.fn(async ({ where }: any) => settings.get(where.key) || null),
    findMany: jest.fn(async () => []),
    upsert: jest.fn(async ({ where, update, create }: any) => {
      const next = settings.get(where.key) ? { ...settings.get(where.key), ...update } : create;
      settings.set(where.key, next);
      return next;
    }),
  },
  holiday: {
    findMany: jest.fn(async () => Array.from(holidays.values())),
    create: jest.fn(async ({ data }: any) => {
      const h = { id: `hol-${holidays.size + 1}`, ...data };
      holidays.set(h.id, h);
      return h;
    }),
    delete: jest.fn(async ({ where }: any) => {
      holidays.delete(where.id);
      return { id: where.id };
    }),
  },
  dailyAttendance: {
    findMany: jest.fn(async () => []),
  },
  travelLog: {
    create: jest.fn(async ({ data }: any) => {
      const t = { id: `tl-${travelLogs.size + 1}`, status: 'PENDING', ...data };
      travelLogs.set(t.id, t);
      return t;
    }),
    findMany: jest.fn(async ({ where }: any = {}) => {
      return Array.from(travelLogs.values())
        .map((l) => ({ ...l, user: users.get(l.userId) }))
        .filter((l) => {
          if (where?.id?.in && !where.id.in.includes(l.id)) return false;
          if (where?.userId && l.userId !== where.userId) return false;
          if (where?.user?.dealerId !== undefined && l.user?.dealerId !== where.user.dealerId) return false;
          return true;
        });
    }),
    findFirst: jest.fn(async ({ where }: any) => {
      return Array.from(travelLogs.values()).find((l) => {
        if (where?.userId && l.userId !== where.userId) return false;
        if (where?.status?.not && l.status === where.status.not) return false;
        return true;
      }) || null;
    }),
    findUnique: jest.fn(async ({ where }: any) => {
      const l = travelLogs.get(where.id);
      return l ? { ...l, user: users.get(l.userId) } : null;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const next = { ...travelLogs.get(where.id), ...data };
      travelLogs.set(where.id, next);
      return next;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const id of where.id.in) {
        if (travelLogs.has(id)) {
          travelLogs.set(id, { ...travelLogs.get(id), ...data });
          count++;
        }
      }
      return { count };
    }),
    delete: jest.fn(async ({ where }: any) => {
      travelLogs.delete(where.id);
      return { id: where.id };
    }),
  },
  task: {
    findMany: jest.fn(async ({ where }: any) => {
      const all = Array.from(tasks.values());
      return all.filter((t) => {
        const and = where?.AND || [];
        return and.every((cond: any) => {
          if (cond.OR) {
            return cond.OR.some((sub: any) => {
              if (sub.createdBy) return t.createdBy === sub.createdBy;
              if (sub.assignedTo) return t.assignedTo === sub.assignedTo;
              if (sub.title?.contains) return t.title.toLowerCase().includes(sub.title.contains.toLowerCase());
              if (sub.description?.contains) return (t.description || '').toLowerCase().includes(sub.description.contains.toLowerCase());
              return false;
            });
          }
          if (cond.status) return t.status === cond.status;
          if (cond.priority) return t.priority === cond.priority;
          if (cond.assignedTo) return t.assignedTo === cond.assignedTo;
          if (cond.createdBy) return t.createdBy === cond.createdBy;
          return true;
        });
      });
    }),
    count: jest.fn(async ({ where }: any) => (await mockPrisma.task.findMany({ where })).length),
    findFirst: jest.fn(async ({ where }: any) => {
      return Array.from(travelLogs.values()).find((l) => {
        if (where?.userId && l.userId !== where.userId) return false;
        if (where?.status?.not && l.status === where.status.not) return false;
        return true;
      }) || null;
    }),
    findUnique: jest.fn(async ({ where }: any) => {
      const t = tasks.get(where.id);
      return t ? { ...t, assignee: t.assignedTo ? users.get(t.assignedTo) : null, creator: users.get(t.createdBy) } : null;
    }),
  },
  customer: {
    findMany: jest.fn(async ({ where }: any) =>
      Array.from(customers.values()).filter((c) => !where?.dealerId || c.dealerId === where.dealerId)
    ),
    count: jest.fn(async ({ where }: any) =>
      Array.from(customers.values()).filter((c) => !where?.dealerId || c.dealerId === where.dealerId).length
    ),
    findFirst: jest.fn(async ({ where }: any) => {
      return Array.from(customers.values()).find((c) => {
        if (where.id && c.id !== where.id) return false;
        if (where.dealerId && c.dealerId !== where.dealerId) return false;
        return true;
      }) || null;
    }),
  },
  invoice: {
    findFirst: jest.fn(async ({ where }: any) => {
      return Array.from(invoices.values()).find((inv) => {
        if (where.id && inv.id !== where.id) return false;
        const cust = customers.get(inv.customerId);
        if (where.customer?.dealerId && cust?.dealerId !== where.customer.dealerId) return false;
        return true;
      }) || null;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const next = { ...invoices.get(where.id), ...data };
      invoices.set(where.id, next);
      return next;
    }),
  },
  teamHierarchy: {
    findUnique: jest.fn(async ({ where }: any) => hierarchies.get(where.userId) || null),
    findMany: jest.fn(async ({ where }: any = {}) => {
      return Array.from(hierarchies.values())
        .map((h) => ({ ...h, user: users.get(h.userId) }))
        .filter((h) => {
          if (where?.user?.dealerId !== undefined && h.user?.dealerId !== where.user.dealerId) return false;
          return true;
        });
    }),
  },
  escalationLog: {
    findFirst: jest.fn(async () => null),
    create: jest.fn(async ({ data }: any) => {
      const e = { id: `esc-${escalations.length + 1}`, ...data };
      escalations.push(e);
      return e;
    }),
  },
  notification: {
    create: jest.fn(async ({ data }: any) => {
      const n = { id: `notif-${notifications.length + 1}`, createdAt: new Date(), ...data };
      notifications.push(n);
      return n;
    }),
  },
  stockItem: {
    fields: { lowStockThreshold: 'lowStockThreshold' },
    findMany: jest.fn(async () => stockItems.filter((s) => s.quantity <= s.lowStockThreshold)),
  },
  visit: {
    findMany: jest.fn(async () => []),
  },
};

jest.mock('../lib/clients', () => ({
  prisma: mockPrisma,
  redis: null,
  redisAvailable: false,
  emailQueue: { add: jest.fn() },
  whatsappQueue: { add: jest.fn() },
}));

const payrollRoutes = require('../routes/payroll.routes').default;
const holidayRoutes = require('../routes/holiday.routes').default;
const attendanceRoutes = require('../routes/attendance.routes').default;
const travelLogRoutes = require('../routes/travel-log.routes').default;
const taskRoutes = require('../routes/task.routes').default;
const { accountsRouter, invoicesRouter } = require('../routes/finance.routes');
const teamHierarchyRoutes = require('../routes/team-hierarchy.routes').default;
const escalationRoutes = require('../routes/escalation.routes').default;
const adminRoutes = require('../routes/admin.routes').default;
const customerRoutes = require('../routes/customer.routes').default;
const { errorHandler } = require('../middlewares/errorHandler');
const { generateAccessToken } = require('../utils/jwt');
const { encryptAadhaar, maskAadhaar } = require('../utils/aadhaar');
const { checkAndNotifyLowStock } = require('../services/stock-monitor.service');
const { notifyTaskStatusChange } = require('../services/notification-generator.service');

const app = express();
app.use(express.json());
app.use('/api/payroll', payrollRoutes);
app.use('/api/holidays', holidayRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/travel-logs', travelLogRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/accounts', accountsRouter);
app.use('/api/invoices', invoicesRouter);
app.use('/api/team', teamHierarchyRoutes);
app.use('/api/escalations', escalationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/customers', customerRoutes);
app.use(errorHandler);

function tok(user: any) {
  return generateAccessToken({
    id: user.id,
    role: user.role,
    dealerId: user.dealerId,
    zoneId: user.zoneId ?? null,
    name: user.name,
    tokenVersion: 0,
  });
}

describe('Phase 2 Access Control Verification', () => {
  const uAdmin = { id: 'u-admin', name: 'Admin', email: 'a@x.com', role: 'ADMIN', dealerId: null, isActive: true, monthlySalary: 50000 };
  const uAcc = { id: 'u-acc', name: 'Acc', email: 'acc@x.com', role: 'ACCOUNTANT', dealerId: null, isActive: true, monthlySalary: 30000 };
  const uSalesD1 = { id: 'u-s1', name: 'Sales1', email: 's1@x.com', role: 'SALESPERSON', dealerId: 'd1', zoneId: 'z1', isActive: true, monthlySalary: 20000 };
  const uSalesD2 = { id: 'u-s2', name: 'Sales2', email: 's2@x.com', role: 'SALESPERSON', dealerId: 'd2', zoneId: 'z1', isActive: true, monthlySalary: 20000 };
  const uHeadD1 = { id: 'u-h1', name: 'Head1', email: 'h1@x.com', role: 'PROJECT_HEAD', dealerId: 'd1', isActive: true, monthlySalary: 40000 };
  const uHeadD2 = { id: 'u-h2', name: 'Head2', email: 'h2@x.com', role: 'PROJECT_HEAD', dealerId: 'd2', isActive: true, monthlySalary: 40000 };
  const uAccD1 = { id: 'u-acc1', name: 'Acc1', email: 'acc1@x.com', role: 'ACCOUNTANT', dealerId: 'd1', isActive: true, monthlySalary: 25000 };
  const uDocD1 = { id: 'u-doc1', name: 'Doc1', email: 'doc1@x.com', role: 'DOCUMENTATION', dealerId: 'd1', isActive: true };
  const uWhD1 = { id: 'u-wh1', name: 'Wh1', email: 'wh1@x.com', role: 'WAREHOUSE', dealerId: 'd1', isActive: true };
  const uWhD2 = { id: 'u-wh2', name: 'Wh2', email: 'wh2@x.com', role: 'WAREHOUSE', dealerId: 'd2', isActive: true };

  beforeEach(() => {
    users.clear();
    dealers.clear();
    zones.clear();
    tasks.clear();
    travelLogs.clear();
    holidays.clear();
    invoices.clear();
    customers.clear();
    notifications.length = 0;
    settings.clear();
    hierarchies.clear();
    escalations.length = 0;
    stockItems.length = 0;

    [uAdmin, uAcc, uSalesD1, uSalesD2, uHeadD1, uHeadD2, uAccD1, uDocD1, uWhD1, uWhD2].forEach((u) => users.set(u.id, { ...u }));
    dealers.set('d1', { id: 'd1', companyName: 'Dealer 1', isActive: true });
    dealers.set('d2', { id: 'd2', companyName: 'Dealer 2', isActive: true });
    zones.set('z1', { id: 'z1', name: 'North Delhi', city: 'Delhi' });
  });

  it('restricts /api/payroll to ADMIN and ACCOUNTANT', async () => {
    await request(app).get('/api/payroll?month=12&year=2026').set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(403);
    await request(app).get('/api/payroll?month=12&year=2026').set('Authorization', `Bearer ${tok(uHeadD1)}`).expect(403);

    const accRes = await request(app).get('/api/payroll?month=12&year=2026').set('Authorization', `Bearer ${tok(uAccD1)}`).expect(200);
    // Dealer accountant only sees dealer d1 staff
    const ids = accRes.body.data.payroll.map((p: any) => p.userId);
    expect(ids).toContain('u-s1');
    expect(ids).not.toContain('u-s2');
  });

  it('restricts /api/holidays writes to ADMIN/ACCOUNTANT and /api/attendance/matrix to managers', async () => {
    await request(app).get('/api/holidays').set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(200);
    await request(app).post('/api/holidays').set('Authorization', `Bearer ${tok(uSalesD1)}`).send({ date: '2026-12-25', name: 'Xmas' }).expect(403);
    const created = await request(app).post('/api/holidays').set('Authorization', `Bearer ${tok(uAcc)}`).send({ date: '2026-12-25', name: 'Xmas' }).expect(200);
    await request(app).delete(`/api/holidays/${created.body.data.id}`).set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(403);
    await request(app).delete(`/api/holidays/${created.body.data.id}`).set('Authorization', `Bearer ${tok(uAdmin)}`).expect(200);

    await request(app).get('/api/attendance/matrix').set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(403);
    await request(app).get('/api/attendance/matrix').set('Authorization', `Bearer ${tok(uHeadD1)}`).expect(200);
  });

  it('enforces travel-log ownership and forbids self-approval', async () => {
    // Salesperson submits own log
    const created = await request(app)
      .post('/api/travel-logs')
      .set('Authorization', `Bearer ${tok(uSalesD1)}`)
      .send({ date: '2026-12-10', stops: [{ lat: 28.6, lng: 77.2 }, { lat: 28.7, lng: 77.2 }] })
      .expect(201);
    const logId = created.body.data.id;

    // Salesperson cannot query another user's logs or approve
    await request(app).get(`/api/travel-logs?userId=${uSalesD2.id}`).set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(403);
    await request(app).patch(`/api/travel-logs/${logId}`).set('Authorization', `Bearer ${tok(uSalesD1)}`).send({ status: 'APPROVED' }).expect(403);

    // Accountant submits own log and tries to approve their own -> refused!
    const accOwn = await request(app)
      .post('/api/travel-logs')
      .set('Authorization', `Bearer ${tok(uAccD1)}`)
      .send({ date: '2026-12-11', stops: [{ lat: 28.6, lng: 77.2 }, { lat: 28.65, lng: 77.2 }] })
      .expect(201);
    await request(app).patch(`/api/travel-logs/${accOwn.body.data.id}`).set('Authorization', `Bearer ${tok(uAccD1)}`).send({ status: 'APPROVED' }).expect(403);
    await request(app).post('/api/travel-logs/bulk-approve').set('Authorization', `Bearer ${tok(uAccD1)}`).send({ logIds: [accOwn.body.data.id], status: 'APPROVED' }).expect(403);

    // Same-dealer accountant can approve salesperson's log; other-dealer cannot
    await request(app).patch(`/api/travel-logs/${logId}`).set('Authorization', `Bearer ${tok(uAccD1)}`).send({ status: 'APPROVED' }).expect(200);
    // Once approved, owner cannot delete it
    await request(app).delete(`/api/travel-logs/${logId}`).set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(403);
  });

  it('keeps task search within owner/assignee filter', async () => {
    tasks.set('t1', { id: 't1', title: 'Solar check', description: 'secret alpha', createdBy: uSalesD1.id, assignedTo: uSalesD1.id, status: 'TODO' });
    tasks.set('t2', { id: 't2', title: 'Solar check', description: 'secret beta', createdBy: uSalesD2.id, assignedTo: uSalesD2.id, status: 'TODO' });

    const res = await request(app)
      .get('/api/tasks?search=Solar')
      .set('Authorization', `Bearer ${tok(uSalesD1)}`)
      .expect(200);

    expect(res.body.tasks.map((t: any) => t.id)).toEqual(['t1']);
  });

  it('scopes finance endpoints by dealer and enforces updateInvoice allowlist', async () => {
    customers.set('c-d2', { id: 'c-d2', dealerId: 'd2', name: 'Cust D2', aadhaarNumber: encryptAadhaar('123456789012') });
    customers.set('c-d1', { id: 'c-d1', dealerId: 'd1', name: 'Cust D1', aadhaarNumber: encryptAadhaar('987654321098') });
    invoices.set('inv-d2', { id: 'inv-d2', customerId: 'c-d2', status: 'DRAFT', totalAmount: 100000, paidAmount: 0, dueAmount: 100000 });
    invoices.set('inv-d1', { id: 'inv-d1', customerId: 'c-d1', status: 'DRAFT', totalAmount: 100000, paidAmount: 0, dueAmount: 100000 });

    // Dealer 1 accountant refused on Dealer 2 customer & invoice
    await request(app).get('/api/accounts/customer/c-d2/financial').set('Authorization', `Bearer ${tok(uAccD1)}`).expect(404);
    await request(app).patch('/api/invoices/inv-d2').set('Authorization', `Bearer ${tok(uAccD1)}`).send({ totalAmount: 500 }).expect(404);
    await request(app).post('/api/invoices/inv-d2/mark-overdue').set('Authorization', `Bearer ${tok(uAccD1)}`).expect(404);

    // Allowed on Dealer 1, but disallowed fields (paidAmount, status, customerId) are ignored
    const upd = await request(app)
      .patch('/api/invoices/inv-d1')
      .set('Authorization', `Bearer ${tok(uAccD1)}`)
      .send({ totalAmount: 120000, paidAmount: 999999, status: 'PAID', customerId: 'c-d2' })
      .expect(200);

    expect(upd.body.data.totalAmount).toBe(120000);
    expect(upd.body.data.paidAmount).toBe(0);
    expect(upd.body.data.status).toBe('DRAFT');
    expect(upd.body.data.customerId).toBe('c-d1');

    // getCustomerFinancials omits aadhaarNumber
    const fin = await request(app).get('/api/accounts/customer/c-d1/financial').set('Authorization', `Bearer ${tok(uAccD1)}`).expect(200);
    expect(fin.body.data.aadhaarNumber).toBeUndefined();
  });

  it('restricts team hierarchy read routes by role and dealer', async () => {
    hierarchies.set(uSalesD1.id, { id: 'h1', userId: uSalesD1.id, supervisorId: uHeadD1.id, level: 1, path: `/${uHeadD1.id}/${uSalesD1.id}/`, isActive: true });
    hierarchies.set(uSalesD2.id, { id: 'h2', userId: uSalesD2.id, supervisorId: uHeadD2.id, level: 1, path: `/${uHeadD2.id}/${uSalesD2.id}/`, isActive: true });

    await request(app).get('/api/team/hierarchy/tree').set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(403);
    await request(app).get(`/api/team/hierarchy/${uSalesD2.id}/structure`).set('Authorization', `Bearer ${tok(uHeadD1)}`).expect(403);

    const tree = await request(app).get('/api/team/hierarchy/tree').set('Authorization', `Bearer ${tok(uHeadD1)}`).expect(200);
    expect(tree.body.data.map((n: any) => n.userId)).toEqual([uSalesD1.id]);

    // Self can read own ancestors without password hash
    const anc = await request(app).get(`/api/team/hierarchy/${uSalesD1.id}/ancestors`).set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(200);
    expect(anc.body.data[0].password).toBeUndefined();
  });

  it('scopes escalation checks and task escalations by dealer', async () => {
    tasks.set('t-d2', { id: 't-d2', title: 'Overdue D2', createdBy: uHeadD2.id, assignedTo: uSalesD2.id, status: 'TODO', dueDate: new Date(Date.now() - 5 * 86400000) });

    await request(app).post('/api/escalations/tasks/t-d2').set('Authorization', `Bearer ${tok(uHeadD1)}`).send({}).expect(403);
    const checkRes = await request(app).post('/api/escalations/check').set('Authorization', `Bearer ${tok(uHeadD1)}`).expect(200);
    expect(checkRes.body.data).toEqual([]);
  });

  it('sends low-stock and task notifications only to matching dealer staff', async () => {
    stockItems.push({ id: 'stk-d1', name: 'Panel', sku: 'P1', quantity: 2, unit: 'Nos', lowStockThreshold: 5, dealerId: 'd1' });
    await checkAndNotifyLowStock();
    const recipients = notifications.map((n) => n.userId);
    expect(recipients).toContain(uWhD1.id);
    expect(recipients).not.toContain(uWhD2.id);

    notifications.length = 0;
    tasks.set('t-d1', { id: 't-d1', title: 'Task D1', createdBy: uSalesD1.id, assignedTo: uSalesD1.id, status: 'COMPLETED' });
    await notifyTaskStatusChange('t-d1', 'COMPLETED' as any, uSalesD1.id);
    expect(notifications.map((n) => n.userId)).toEqual([uHeadD1.id]);
  });

  it('saves zoneId on createUser and validates role, dealer and zone', async () => {
    await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${tok(uAdmin)}`)
      .send({ name: 'Bad Sales', email: 'bs@x.com', role: 'SALESPERSON' })
      .expect(400); // missing zoneId

    await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${tok(uAdmin)}`)
      .send({ name: 'Bad Role', email: 'br@x.com', role: 'SUPER_GOD' })
      .expect(400);

    const ok = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${tok(uAdmin)}`)
      .send({ name: 'Good Sales', email: 'gs@x.com', role: 'SALESPERSON', dealerId: 'd1', zoneId: 'z1' })
      .expect(200);
    expect(ok.body.data.zoneId).toBe('z1');
    expect(ok.body.data.dealerId).toBe('d1');
  });

  it('encrypts Aadhaar and exposes masked last-4 digits only to authorized roles', async () => {
    const encrypted = encryptAadhaar('1234 5678 9012');
    expect(encrypted).toMatch(/^enc:v1:/);
    expect(encrypted).not.toContain('9012');
    expect(maskAadhaar(encrypted)).toBe('XXXX-XXXX-9012');

    customers.set('c-aadhaar', { id: 'c-aadhaar', dealerId: 'd1', name: 'Aadhaar Cust', aadhaarNumber: encrypted });

    const docList = await request(app).get('/api/customers').set('Authorization', `Bearer ${tok(uDocD1)}`).expect(200);
    expect(docList.body.data[0].aadhaarNumber).toBeUndefined();
    expect(docList.body.data[0].aadhaarMasked).toBe('XXXX-XXXX-9012');

    const salesList = await request(app).get('/api/customers').set('Authorization', `Bearer ${tok(uSalesD1)}`).expect(200);
    expect(salesList.body.data[0].aadhaarNumber).toBeUndefined();
    expect(salesList.body.data[0].aadhaarMasked).toBeUndefined();
  });
});

process.env.JWT_SECRET = 'test-jwt-secret-phase4';
process.env.DISABLE_REDIS = 'true';

import request from 'supertest';
import express from 'express';

const users = new Map<string, any>();
const dealers = new Map<string, any>();
const zones = new Map<string, any>();
const rawLeads = new Map<string, any>();
const leads = new Map<string, any>();
const customers = new Map<string, any>();
const invoices = new Map<string, any>();
const dispatches = new Map<string, any>();
const bomItems: any[] = [];
const stockItems = new Map<string, any>();
const stockTransactions: any[] = [];
const tasks: any[] = [];
const notifications: any[] = [];
const settings = new Map<string, any>();
const timelineEvents: any[] = [];
const escalationLogs: any[] = [];
const callLogs: any[] = [];
const visits: any[] = [];

const matchWhere = (obj: any, where: any = {}): boolean => {
  for (const [k, v] of Object.entries(where || {})) {
    if (v === undefined) continue;
    if (k === 'OR' && Array.isArray(v)) {
      if (!v.some((c) => matchWhere(obj, c))) return false;
      continue;
    }
    if (k === 'AND' && Array.isArray(v)) {
      if (!v.every((c) => matchWhere(obj, c))) return false;
      continue;
    }
    if (k === 'NOT') {
      if (matchWhere(obj, v)) return false;
      continue;
    }
    if (k === 'customer' && typeof v === 'object' && v) {
      const c = customers.get(obj.customerId);
      if (!c || !matchWhere(c, v)) return false;
      continue;
    }
    if (k === 'lead' && typeof v === 'object' && v) {
      const l = leads.get(obj.leadId);
      if (!l || !matchWhere(l, v)) return false;
      continue;
    }
    const val = obj[k];
    if (v === null) {
      if (val !== null && val !== undefined) return false;
    } else if (typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v && !(v as any).in.includes(val)) return false;
      if ('notIn' in v && (v as any).notIn.includes(val)) return false;
      if ('not' in v && val === (v as any).not) return false;
      if ('contains' in v && (typeof val !== 'string' || !val.toLowerCase().includes(String((v as any).contains).toLowerCase()))) return false;
      if ('startsWith' in v && (typeof val !== 'string' || !val.startsWith(String((v as any).startsWith)))) return false;
      if ('gte' in v && (!val || new Date(val) < new Date((v as any).gte))) return false;
      if ('lte' in v && (!val || new Date(val) > new Date((v as any).lte))) return false;
      if ('lt' in v && (!val || new Date(val) >= new Date((v as any).lt))) return false;
      if ('gt' in v && Number(val ?? 0) <= Number((v as any).gt)) return false;
      if ('equals' in v && val !== (v as any).equals) return false;
    } else if (val !== v) {
      return false;
    }
  }
  return true;
};

const mockPrisma: any = {
  $use: jest.fn(),
  $transaction: jest.fn(async (fnOrArr: any) => {
    if (Array.isArray(fnOrArr)) return Promise.all(fnOrArr);
    return fnOrArr(mockPrisma);
  }),
  $queryRaw: jest.fn(async () => [{ '?column?': 1 }]),
  user: {
    findUnique: jest.fn(async ({ where, select }: any) => {
      const u = where.id
        ? users.get(where.id)
        : Array.from(users.values()).find((x) => x.email === where.email);
      if (!u) return null;
      if (!select) return { ...u };
      const out: any = {};
      for (const k of Object.keys(select)) if (select[k]) out[k] = u[k];
      return out;
    }),
    findFirst: jest.fn(async ({ where }: any = {}) =>
      Array.from(users.values()).find((u) => matchWhere(u, where)) || null
    ),
    findMany: jest.fn(async ({ where }: any = {}) =>
      Array.from(users.values()).filter((u) => matchWhere(u, where))
    ),
    count: jest.fn(async ({ where }: any = {}) =>
      Array.from(users.values()).filter((u) => matchWhere(u, where)).length
    ),
    create: jest.fn(async ({ data }: any) => {
      const u = { id: `usr-${users.size + 1}`, createdAt: new Date(), ...data };
      users.set(u.id, u);
      return { ...u };
    }),
  },
  dealer: {
    findMany: jest.fn(async () =>
      Array.from(dealers.values()).map((d) => ({
        ...d,
        adminUser: d.adminUserId ? users.get(d.adminUserId) || null : null,
        _count: {
          users: Array.from(users.values()).filter((u) => u.dealerId === d.id).length,
          customers: Array.from(customers.values()).filter((c) => c.dealerId === d.id).length,
          leads: Array.from(leads.values()).filter((l) => l.dealerId === d.id).length,
        },
      }))
    ),
    findUnique: jest.fn(async ({ where }: any) => dealers.get(where.id) || null),
    count: jest.fn(async ({ where }: any = {}) =>
      Array.from(dealers.values()).filter((d) => matchWhere(d, where)).length
    ),
    create: jest.fn(async ({ data }: any) => {
      const d = { id: `dlr-${dealers.size + 1}`, createdAt: new Date(), ...data };
      dealers.set(d.id, d);
      return d;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const next = { ...dealers.get(where.id), ...data };
      dealers.set(where.id, next);
      return next;
    }),
  },
  zone: {
    findUnique: jest.fn(async ({ where }: any) => zones.get(where.id) || null),
    findFirst: jest.fn(async () => Array.from(zones.values())[0] || null),
  },
  rawLead: {
    findFirst: jest.fn(async ({ where }: any) =>
      Array.from(rawLeads.values()).find((r) => matchWhere(r, where)) || null
    ),
    findMany: jest.fn(async ({ where }: any = {}) =>
      Array.from(rawLeads.values()).filter((r) => matchWhere(r, where))
    ),
    create: jest.fn(async ({ data }: any) => {
      const r = { id: `rl-${rawLeads.size + 1}`, createdAt: new Date(), status: 'NEW', ...data };
      rawLeads.set(r.id, r);
      return r;
    }),
    createMany: jest.fn(async ({ data }: any) => {
      data.forEach((d: any) => {
        const r = { id: `rl-${rawLeads.size + 1}`, createdAt: new Date(), status: 'NEW', ...d };
        rawLeads.set(r.id, r);
      });
      return { count: data.length };
    }),
    groupBy: jest.fn(async ({ where }: any = {}) => {
      const map = new Map<string, number>();
      Array.from(rawLeads.values())
        .filter((r) => matchWhere(r, where))
        .forEach((r) => map.set(r.status, (map.get(r.status) || 0) + 1));
      return Array.from(map.entries()).map(([status, count]) => ({ status, _count: { _all: count } }));
    }),
  },
  lead: {
    findFirst: jest.fn(async ({ where }: any) =>
      Array.from(leads.values()).find((l) => matchWhere(l, where)) || null
    ),
    findMany: jest.fn(async ({ where }: any = {}) =>
      Array.from(leads.values()).filter((l) => matchWhere(l, where))
    ),
    count: jest.fn(async ({ where }: any = {}) =>
      Array.from(leads.values()).filter((l) => matchWhere(l, where)).length
    ),
    create: jest.fn(async ({ data }: any) => {
      const l = { id: `ld-${leads.size + 1}`, createdAt: new Date(), status: 'NEW', ...data };
      leads.set(l.id, l);
      return l;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const next = { ...leads.get(where.id), ...data };
      leads.set(where.id, next);
      return next;
    }),
  },
  customer: {
    findFirst: jest.fn(async ({ where }: any) => {
      const c = Array.from(customers.values()).find((x) => matchWhere(x, where));
      if (!c) return null;
      return {
        ...c,
        docChecklist: c.docChecklist || null,
        siteSurveys: c.siteSurveys || [],
        bomItems: bomItems.filter((b) => b.customerId === c.id),
      };
    }),
    findMany: jest.fn(async ({ where }: any = {}) =>
      Array.from(customers.values())
        .filter((c) => matchWhere(c, where))
        .map((c) => ({
          ...c,
          dealer: c.dealerId ? dealers.get(c.dealerId) || null : null,
          documentationUser: c.assignedDocumentation ? users.get(c.assignedDocumentation) || null : null,
          installationUser: c.assignedInstallation ? users.get(c.assignedInstallation) || null : null,
          accountantUser: c.assignedAccountant ? users.get(c.assignedAccountant) || null : null,
          docChecklist: c.docChecklist || null,
          siteSurveys: c.siteSurveys || [],
          bomItems: bomItems.filter((b) => b.customerId === c.id),
          dispatches: Array.from(dispatches.values()).filter((d) => d.customerId === c.id),
          invoices: Array.from(invoices.values()).filter((i) => i.customerId === c.id),
          timelineEvents: timelineEvents.filter((t) => t.customerId === c.id),
        }))
    ),
    count: jest.fn(async ({ where }: any = {}) =>
      Array.from(customers.values()).filter((c) => matchWhere(c, where)).length
    ),
    update: jest.fn(async ({ where, data }: any) => {
      const next = { ...customers.get(where.id), ...data };
      customers.set(where.id, next);
      return next;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const [id, c] of customers.entries()) {
        if (matchWhere(c, where)) {
          customers.set(id, { ...c, ...data });
          count++;
        }
      }
      return { count };
    }),
  },
  invoice: {
    findMany: jest.fn(async ({ where }: any = {}) =>
      Array.from(invoices.values())
        .filter((i) => matchWhere(i, where))
        .map((i) => ({ ...i, customer: customers.get(i.customerId) || null }))
    ),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const [id, inv] of invoices.entries()) {
        if (matchWhere(inv, where)) {
          invoices.set(id, { ...inv, ...data });
          count++;
        }
      }
      return { count };
    }),
  },
  dispatch: {
    findFirst: jest.fn(async ({ where }: any) => {
      const d = Array.from(dispatches.values()).find((x) => matchWhere(x, where));
      if (!d) return null;
      return { ...d, customer: customers.get(d.customerId) || null };
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const next = { ...dispatches.get(where.id), ...data };
      dispatches.set(where.id, next);
      return next;
    }),
  },
  bOMItem: {
    findMany: jest.fn(async ({ where }: any = {}) => bomItems.filter((b) => matchWhere(b, where))),
    count: jest.fn(async ({ where }: any = {}) => bomItems.filter((b) => matchWhere(b, where)).length),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      bomItems.forEach((b, i) => {
        if (matchWhere(b, where)) {
          bomItems[i] = { ...b, ...data };
          count++;
        }
      });
      return { count };
    }),
  },
  stockItem: {
    fields: { lowStockThreshold: 'lowStockThreshold' },
    findFirst: jest.fn(async ({ where }: any) =>
      Array.from(stockItems.values()).find((s) => matchWhere(s, where)) || null
    ),
    findUnique: jest.fn(async ({ where }: any) => stockItems.get(where.id) || null),
    findMany: jest.fn(async () =>
      Array.from(stockItems.values()).filter((s) => s.quantity <= s.lowStockThreshold)
    ),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const [id, s] of stockItems.entries()) {
        if (matchWhere(s, where)) {
          const inc = data.quantity?.increment ?? 0;
          stockItems.set(id, { ...s, quantity: s.quantity + inc });
          count++;
        }
      }
      return { count };
    }),
  },
  stockTransaction: {
    create: jest.fn(async ({ data }: any) => {
      stockTransactions.push(data);
      return data;
    }),
  },
  task: {
    findMany: jest.fn(async ({ where }: any = {}) =>
      tasks
        .filter((t) => matchWhere(t, where))
        .map((t) => ({
          ...t,
          assignee: t.assignedTo ? users.get(t.assignedTo) || null : null,
          creator: t.createdBy ? users.get(t.createdBy) || null : null,
        }))
    ),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      tasks.forEach((t, i) => {
        if (matchWhere(t, where)) {
          tasks[i] = { ...t, ...data };
          count++;
        }
      });
      return { count };
    }),
  },
  notification: {
    findFirst: jest.fn(async ({ where }: any = {}) => notifications.find((n) => matchWhere(n, where)) || null),
    create: jest.fn(async ({ data }: any) => {
      const n = { id: `notif-${notifications.length + 1}`, isRead: false, createdAt: new Date(), ...data };
      notifications.push(n);
      return n;
    }),
    createMany: jest.fn(async ({ data }: any) => {
      data.forEach((d: any) =>
        notifications.push({ id: `notif-${notifications.length + 1}`, isRead: false, createdAt: new Date(), ...d })
      );
      return { count: data.length };
    }),
    deleteMany: jest.fn(async ({ where }: any) => {
      let count = 0;
      for (let i = notifications.length - 1; i >= 0; i--) {
        if (matchWhere(notifications[i], where)) {
          notifications.splice(i, 1);
          count++;
        }
      }
      return { count };
    }),
  },
  systemSetting: {
    findUnique: jest.fn(async ({ where }: any) => settings.get(where.key) || null),
    findMany: jest.fn(async ({ where }: any = {}) =>
      Array.from(settings.values()).filter((s) => matchWhere(s, where))
    ),
    upsert: jest.fn(async ({ where, update, create }: any) => {
      const ex = settings.get(where.key);
      const next = ex ? { ...ex, ...update } : { id: `set-${settings.size + 1}`, ...create };
      settings.set(where.key, next);
      return next;
    }),
  },
  timelineEvent: {
    count: jest.fn(async ({ where }: any = {}) => timelineEvents.filter((e) => matchWhere(e, where)).length),
    findMany: jest.fn(async ({ where }: any = {}) =>
      timelineEvents
        .filter((e) => matchWhere(e, where))
        .map((e) => ({
          ...e,
          performer: e.performedBy ? users.get(e.performedBy) || null : null,
          customer: e.customerId ? customers.get(e.customerId) || null : null,
          lead: e.leadId ? leads.get(e.leadId) || null : null,
        }))
    ),
    create: jest.fn(async ({ data }: any) => {
      const e = { id: `evt-${timelineEvents.length + 1}`, createdAt: new Date(), ...data };
      timelineEvents.push(e);
      return e;
    }),
    createMany: jest.fn(async ({ data }: any) => {
      data.forEach((d: any) => timelineEvents.push({ id: `evt-${timelineEvents.length + 1}`, createdAt: new Date(), ...d }));
      return { count: data.length };
    }),
  },
  escalationLog: {
    findMany: jest.fn(async () => escalationLogs),
    count: jest.fn(async () => escalationLogs.length),
  },
  callLog: {
    count: jest.fn(async ({ where }: any = {}) => callLogs.filter((c) => matchWhere(c, where)).length),
  },
  document: {
    count: jest.fn(async () => 0),
  },
  visit: {
    findMany: jest.fn(async () => visits),
    count: jest.fn(async ({ where }: any = {}) => visits.filter((v) => matchWhere(v, where)).length),
    updateMany: jest.fn(async () => ({ count: 0 })),
  },
  solarProposal: {
    count: jest.fn(async () => 0),
  },
  payment: {
    aggregate: jest.fn(async () => ({ _sum: { amount: 25000 } })),
  },
};

const uploadedBuffers: Array<{ key: string; buffer: Buffer; contentType: string }> = [];

jest.mock('../lib/clients', () => ({
  prisma: mockPrisma,
  redis: null,
  redisAvailable: false,
}));

jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn(() => ({
    send: async (cmd: any) => {
      uploadedBuffers.push({
        key: cmd.input.Key,
        buffer: cmd.input.Body,
        contentType: cmd.input.ContentType,
      });
      return {};
    },
  })),
  PutObjectCommand: jest.fn((input: any) => ({ input })),
  GetObjectCommand: jest.fn((input: any) => ({ input })),
}));

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(async (_client: any, cmd: any) => `https://signed/${cmd.input.Key}`),
}));

import { generateAccessToken } from '../utils/jwt';
import { errorHandler } from '../middlewares/errorHandler';
import { UserRole } from '@slar-crm/shared';
import adminRoutes from '../routes/admin.routes';
import notificationRoutes from '../routes/notification.routes';
import leadRoutes from '../routes/lead.routes';
import rawLeadRoutes from '../routes/rawLead.routes';
import installationRoutes from '../routes/installation.routes';
import customerRoutes from '../routes/customer.routes';
import solarConfigRoutes from '../routes/solar-config.routes';
import solarEngineRoutes from '../routes/solar-engine.routes';
import projectHeadRoutes from '../routes/project-head.routes';
import { uploadBase64ToS3 } from '../utils/s3';
import {
  notifyTaskDueSoon,
  notifyTaskOverdue,
  notifyLeadFollowUpsDue,
} from '../services/notification-generator.service';

const app = express();
app.use(express.json());
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/leads', leadRoutes);
app.use('/api/raw-leads', rawLeadRoutes);
app.use('/api/installation', installationRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/admin/solar-config', solarConfigRoutes);
app.use('/api/solar-engine', solarEngineRoutes);
app.use('/api/project-head', projectHeadRoutes);
app.use(errorHandler);

const tokenFor = (u: any) =>
  generateAccessToken({
    id: u.id,
    role: u.role,
    dealerId: u.dealerId,
    zoneId: u.zoneId ?? null,
    name: u.name ?? 'Test User',
    tokenVersion: 0,
  });

describe('Phase 4: Real Data, Workflows, Notifications, Dispatch Delivery & Customer Cancellation', () => {
  beforeEach(() => {
    users.clear();
    dealers.clear();
    zones.clear();
    rawLeads.clear();
    leads.clear();
    customers.clear();
    invoices.clear();
    dispatches.clear();
    bomItems.length = 0;
    stockItems.clear();
    stockTransactions.length = 0;
    tasks.length = 0;
    notifications.length = 0;
    settings.clear();
    timelineEvents.length = 0;
    escalationLogs.length = 0;
    callLogs.length = 0;
    visits.length = 0;
    uploadedBuffers.length = 0;

    zones.set('zone-1', { id: 'zone-1', name: 'Pune West', city: 'Pune' });

    users.set('admin-1', { id: 'admin-1', email: 'admin@test.local', name: 'Admin', role: UserRole.ADMIN, dealerId: null, isActive: true });
    users.set('ph-1', { id: 'ph-1', email: 'ph@test.local', name: 'Head', role: UserRole.PROJECT_HEAD, dealerId: null, isActive: true });
    users.set('wh-1', { id: 'wh-1', email: 'wh@test.local', name: 'Warehouse', role: UserRole.WAREHOUSE, dealerId: null, isActive: true });
    users.set('acc-1', { id: 'acc-1', email: 'acc@test.local', name: 'Accountant', role: UserRole.ACCOUNTANT, dealerId: null, isActive: true });
    users.set('sales-1', { id: 'sales-1', email: 'sales@test.local', name: 'Sales', role: UserRole.SALESPERSON, dealerId: null, zoneId: 'zone-1', isActive: true });
    users.set('inst-1', { id: 'inst-1', email: 'inst@test.local', name: 'Installer A', role: UserRole.INSTALLATION, dealerId: null, isActive: true });
    users.set('inst-2', { id: 'inst-2', email: 'inst2@test.local', name: 'Installer B', role: UserRole.INSTALLATION, dealerId: null, isActive: true });
    users.set('caller-1', { id: 'caller-1', email: 'caller@test.local', name: 'Caller', role: UserRole.CALLING_STAFF, dealerId: null, isActive: true });
  });

  test('dealer CRUD, audit log, health check, and notification /clear route work with real data', async () => {
    const adminTok = tokenFor(users.get('admin-1'));

    // Refused: createDealer missing fields
    const badDealer = await request(app)
      .post('/api/admin/dealers')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ companyName: 'No Admin Info' });
    expect(badDealer.status).toBe(400);

    // Allowed: createDealer provisions dealer + adminUser + temp password
    const goodDealer = await request(app)
      .post('/api/admin/dealers')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        companyName: 'Helios Pune',
        adminName: 'Rohan Partner',
        adminEmail: 'rohan@heliospune.test',
        phone: '9820098200',
        address: 'Pune Maharashtra',
      });
    expect(goodDealer.status).toBe(201);
    expect(goodDealer.body.temporaryPassword).toBeTruthy();

    const listDealers = await request(app).get('/api/admin/dealers').set('Authorization', `Bearer ${adminTok}`);
    expect(listDealers.status).toBe(200);
    expect(listDealers.body.data).toHaveLength(1);
    expect(listDealers.body.data[0].name).toBe('Helios Pune');

    // Audit returns real timelineEvents
    timelineEvents.push({
      id: 'evt-seed-1',
      eventType: 'USER_UPDATED',
      description: 'Updated settings',
      performedBy: 'admin-1',
      createdAt: new Date(),
    });
    const audit = await request(app).get('/api/admin/audit').set('Authorization', `Bearer ${adminTok}`);
    expect(audit.status).toBe(200);
    expect(audit.body.data.length).toBeGreaterThanOrEqual(1);
    expect(audit.body.data[0].action).toBe('USER_UPDATED');

    // Health returns real DB & Redis checks
    const health = await request(app).get('/api/admin/health').set('Authorization', `Bearer ${adminTok}`);
    expect(health.status).toBe(200);
    expect(health.body.data.db).toBe('CONNECTED');
    expect(typeof health.body.data.memoryPct).toBe('number');

    // DELETE /notifications/clear runs clear handler (not /:id)
    notifications.push({ id: 'n-1', userId: 'admin-1', title: 'Hi', isRead: false, createdAt: new Date() });
    const cleared = await request(app).delete('/api/notifications/clear').set('Authorization', `Bearer ${adminTok}`);
    expect(cleared.status).toBe(200);
    expect(notifications.filter((n) => n.userId === 'admin-1')).toHaveLength(0);
  });

  test('uploadBase64ToS3 strips data URL prefix cleanly and reminder jobs deduplicate daily while ignoring CANCELLED tasks', async () => {
    const sampleBytes = Buffer.from('PNG_SIGNATURE_PAYLOAD');
    const dataUrl = `data:image/png;base64,${sampleBytes.toString('base64')}`;
    await uploadBase64ToS3(dataUrl, 'signatures/sig-1.png');
    expect(uploadedBuffers).toHaveLength(1);
    expect(uploadedBuffers[0].buffer.toString()).toBe('PNG_SIGNATURE_PAYLOAD');

    const tomorrow = new Date(Date.now() + 3600_000);
    const yesterday = new Date(Date.now() - 86400_000);
    tasks.push(
      { id: 't-due', title: 'Call customer', status: 'TODO', dueDate: tomorrow, assignedTo: 'sales-1', createdBy: 'admin-1' },
      { id: 't-over', title: 'Submit form', status: 'IN_PROGRESS', dueDate: yesterday, assignedTo: 'sales-1', createdBy: 'admin-1' },
      { id: 't-cancel', title: 'Cancelled task', status: 'CANCELLED', dueDate: yesterday, assignedTo: 'sales-1', createdBy: 'admin-1' }
    );
    rawLeads.set('rl-due', {
      id: 'rl-due',
      name: 'FollowUp Prospect',
      phone: '9876543210',
      status: 'FOLLOW_UP',
      assignedTo: 'caller-1',
      followUpAt: yesterday,
    });

    // Run twice in the same day -> each reminder is sent ONCE, cancelled task gets 0 notifications
    await notifyTaskDueSoon();
    await notifyTaskDueSoon();
    await notifyTaskOverdue();
    await notifyTaskOverdue();
    await notifyLeadFollowUpsDue();
    await notifyLeadFollowUpsDue();

    const salesDueNotifs = notifications.filter((n) => n.userId === 'sales-1' && n.type === 'TASK_DUE_SOON');
    const salesOverdueNotifs = notifications.filter((n) => n.userId === 'sales-1' && n.type === 'TASK_OVERDUE');
    const cancelledNotifs = notifications.filter((n) => n.entityId === 't-cancel');
    const followUpNotifs = notifications.filter((n) => n.userId === 'caller-1' && n.type === 'FOLLOW_UP_REMINDER');

    expect(salesDueNotifs).toHaveLength(1);
    expect(salesOverdueNotifs).toHaveLength(1);
    expect(cancelledNotifs).toHaveLength(0);
    expect(followUpNotifs).toHaveLength(1);
  });

  test('lead transitions disallow skipping stages and duplicate phone check rejects cross-table duplicates', async () => {
    const salesTok = tokenFor(users.get('sales-1'));
    const callerTok = tokenFor(users.get('caller-1'));

    leads.set('ld-1', {
      id: 'ld-1',
      name: 'Meera',
      phone: '9988776655',
      address: 'Baner',
      status: 'NEW',
      assignedSalesperson: 'sales-1',
      dealerId: null,
      customerId: null,
    });

    // Refused: cannot jump directly from NEW to NEGOTIATION
    const badJump = await request(app)
      .patch('/api/leads/ld-1')
      .set('Authorization', `Bearer ${salesTok}`)
      .send({ status: 'NEGOTIATION' });
    expect(badJump.status).toBe(400);
    expect(badJump.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Allowed: NEW -> FOLLOW_UP
    const goodStep = await request(app)
      .patch('/api/leads/ld-1')
      .set('Authorization', `Bearer ${salesTok}`)
      .send({ status: 'FOLLOW_UP' });
    expect(goodStep.status).toBe(200);
    expect(goodStep.body.data.status).toBe('FOLLOW_UP');

    // Duplicate phone check: uploading raw lead with +91-9988776655 (already in Lead table!) is flagged duplicate
    const bulkRes = await request(app)
      .post('/api/raw-leads/bulk')
      .set('Authorization', `Bearer ${callerTok}`)
      .send({
        records: [
          { name: 'Dup Meera', phone: '+91 9988776655' },
          { name: 'Fresh Lead', phone: '9123456789' },
        ],
      });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.data.duplicates).toBe(1);
    expect(bulkRes.body.data.inserted).toBe(1);
  });

  test('installer confirms dispatch receipt or reports missing parts, and authorized users can cancel customers with stock return', async () => {
    const inst1Tok = tokenFor(users.get('inst-1'));
    const inst2Tok = tokenFor(users.get('inst-2'));
    const salesTok = tokenFor(users.get('sales-1'));
    const adminTok = tokenFor(users.get('admin-1'));
    const phTok = tokenFor(users.get('ph-1'));

    customers.set('cust-1', {
      id: 'cust-1',
      customerCode: 'CUST-2026-0001',
      name: 'Suresh Nair',
      phone: '9811122233',
      status: 'ACTIVE',
      dealerId: null,
      assignedSalesperson: 'sales-1',
      assignedInstallation: 'inst-1',
      createdAt: new Date(Date.now() - 4 * 86400_000), // 4 days ago
      docChecklist: { completedAt: new Date(Date.now() - 4 * 86400_000) },
      siteSurveys: [],
    });
    stockItems.set('stk-1', { id: 'stk-1', sku: 'PAN-540', name: 'Panel 540W', quantity: 10, lowStockThreshold: 2, dealerId: null });
    bomItems.push({ id: 'bom-1', customerId: 'cust-1', sku: 'PAN-540', itemName: 'Panel 540W', quantity: 6, unit: 'Nos', status: 'DISPATCHED' });
    dispatches.set('disp-1', {
      id: 'disp-1',
      customerId: 'cust-1',
      dispatchedBy: 'wh-1',
      status: 'DISPATCHED',
      items: [{ itemName: 'Panel 540W', sku: 'PAN-540', quantity: 6, unit: 'Nos' }],
      dispatchedAt: new Date(),
    });
    tasks.push({
      id: 't-cust',
      title: 'Follow up CUST-2026-0001',
      description: 'Install prep',
      status: 'TODO',
      createdBy: 'ph-1',
      assignedTo: 'inst-1',
    });

    // Project Head stage SLA: configure SURVEY warningDays=5, criticalDays=10 -> 4 days in SURVEY is GREEN (not hardcoded AMBER/RED)
    settings.set('SLA_SETTINGS', {
      key: 'SLA_SETTINGS',
      value: JSON.stringify({
        whatsappEnabled: false,
        emailEnabled: false,
        escalation2DayEnabled: true,
        escalation4DayEnabled: true,
        stageLimits: {
          DOCUMENTS: { warningDays: 2, criticalDays: 4 },
          SURVEY: { warningDays: 5, criticalDays: 10 },
          MATERIAL: { warningDays: 2, criticalDays: 4 },
          INSTALLATION: { warningDays: 3, criticalDays: 6 },
          PAYMENT: { warningDays: 5, criticalDays: 10 },
        },
      }),
    });
    const boardRes = await request(app).get('/api/project-head/kanban').set('Authorization', `Bearer ${phTok}`);
    expect(boardRes.status).toBe(200);
    expect(boardRes.body.data[0].delayFlag).toBe('GREEN');

    // Solar Config persistence: save panel & read back from proposal-config
    const savePanel = await request(app)
      .post('/api/admin/solar-config/panels')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ brand: 'CustomCo', model: 'CC-600', wattage: 600 });
    expect(savePanel.status).toBe(200);
    const propCfg = await request(app)
      .get('/api/solar-engine/proposal-config')
      .set('Authorization', `Bearer ${salesTok}`);
    expect(propCfg.status).toBe(200);
    expect(propCfg.body.data.panels.some((p: any) => p.model === 'CC-600')).toBe(true);

    // Refused: wrong installer cannot confirm dispatch receipt
    const wrongInst = await request(app)
      .post('/api/installation/dispatches/disp-1/confirm')
      .set('Authorization', `Bearer ${inst2Tok}`)
      .send({ delivered: true });
    expect([403, 404]).toContain(wrongInst.status);

    // Report missing parts keeps status DISPATCHED and notifies warehouse
    const shortage = await request(app)
      .post('/api/installation/dispatches/disp-1/confirm')
      .set('Authorization', `Bearer ${inst1Tok}`)
      .send({ delivered: false, missingItems: ['MC4 Connectors'], notes: '1 box short' });
    expect(shortage.status).toBe(200);
    expect(dispatches.get('disp-1').status).toBe('DISPATCHED');
    expect(notifications.some((n) => n.userId === 'wh-1' && n.type === 'DISPATCH_SHORTAGE')).toBe(true);

    // Confirm delivery marks DELIVERED
    const delivered = await request(app)
      .post('/api/installation/dispatches/disp-1/confirm')
      .set('Authorization', `Bearer ${inst1Tok}`)
      .send({ delivered: true, notes: 'Received replacement box' });
    expect(delivered.status).toBe(200);
    expect(dispatches.get('disp-1').status).toBe('DELIVERED');

    // Refused: salesperson cannot cancel customer
    const forbiddenCancel = await request(app)
      .post('/api/customers/cust-1/cancel')
      .set('Authorization', `Bearer ${salesTok}`)
      .send({ reason: 'Changed mind', refundAmount: 10000, returnStock: true });
    expect(forbiddenCancel.status).toBe(403);

    // Refused: a refund above the 25,000 the customer has paid
    const tooMuch = await request(app)
      .post('/api/customers/cust-1/cancel')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ reason: 'Customer relocated', refundAmount: 25001, returnStock: true });
    expect(tooMuch.status).toBe(400);

    // Allowed: admin cancels customer with stock return -> stock goes back 10 + 6 = 16, task cancelled
    const cancelRes = await request(app)
      .post('/api/customers/cust-1/cancel')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ reason: 'Customer relocated', refundAmount: 25000, returnStock: true });
    expect(cancelRes.status).toBe(200);
    expect(stockItems.get('stk-1').quantity).toBe(16);
    expect(tasks[0].status).toBe('CANCELLED');
    expect(cancelRes.body.data.returnedItemsCount).toBe(1);

    // Cancelled customer disappears from active Project Head board
    const boardAfter = await request(app).get('/api/project-head/kanban').set('Authorization', `Bearer ${phTok}`);
    expect(boardAfter.status).toBe(200);
    expect(boardAfter.body.data).toHaveLength(0);
  });
});

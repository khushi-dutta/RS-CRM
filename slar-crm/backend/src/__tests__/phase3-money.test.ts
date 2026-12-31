process.env.JWT_SECRET = 'test-jwt-secret-phase3';
process.env.DISABLE_REDIS = 'true';

import request from 'supertest';
import express from 'express';

const users = new Map<string, any>();
const settings = new Map<string, any>();
const leads = new Map<string, any>();
const proposals = new Map<string, any>();
const customers = new Map<string, any>();
const invoices = new Map<string, any>();
const payments = new Map<string, any>();
const holidays = new Map<string, any>();
const attendances: any[] = [];
const travelLogs = new Map<string, any>();
const visits: any[] = [];
const documents: any[] = [];
const checklists: any[] = [];
const notifications: any[] = [];
const timelineEvents: any[] = [];

const matchWhere = (obj: any, where: any = {}): boolean => {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === 'OR' && Array.isArray(v)) {
      if (!v.some((clause) => matchWhere(obj, clause))) return false;
      continue;
    }
    if (k === 'customer' && typeof v === 'object') {
      const cust = customers.get(obj.customerId);
      if (!cust || !matchWhere(cust, v)) return false;
      continue;
    }
    const val = obj[k];
    if (v === null) {
      if (val !== null && val !== undefined) return false;
    } else if (typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v && !(v as any).in.includes(val)) return false;
      if ('not' in v && val === (v as any).not) return false;
      if ('startsWith' in v && (typeof val !== 'string' || !val.startsWith((v as any).startsWith))) return false;
      if ('gte' in v && (!(val instanceof Date) ? new Date(val) : val) < new Date((v as any).gte)) return false;
      if ('lte' in v && (!(val instanceof Date) ? new Date(val) : val) > new Date((v as any).lte)) return false;
      if ('lt' in v && (!val || new Date(val) >= new Date((v as any).lt))) return false;
      if ('gt' in v && Number(val ?? 0) <= Number((v as any).gt)) return false;
    } else if (val !== v) {
      return false;
    }
  }
  return true;
};

const pickSelect = (obj: any, select?: any) => {
  if (!obj) return null;
  if (!select) return { ...obj };
  const out: any = {};
  for (const [k, v] of Object.entries(select)) {
    if (v === true) out[k] = obj[k];
    else if (typeof v === 'object' && v && 'select' in v) {
      if (k === 'lead') {
        const src = obj.lead || (obj.leadId ? leads.get(obj.leadId) : null);
        out.lead = src ? pickSelect(src, (v as any).select) : null;
      } else if (k === 'customer') {
        const src = obj.customer || (obj.customerId ? customers.get(obj.customerId) : null);
        out.customer = src ? pickSelect(src, (v as any).select) : null;
      } else {
        out[k] = obj[k];
      }
    }
  }
  return out;
};

const mockPrisma: any = {
  $use: jest.fn(),
  $transaction: jest.fn(async (fn: any) => fn(mockPrisma)),
  user: {
    findUnique: jest.fn(async ({ where, select }: any) => {
      const found = where.id
        ? users.get(where.id)
        : Array.from(users.values()).find((u) => u.email === where.email);
      return found ? pickSelect(found, select) : null;
    }),
    findMany: jest.fn(async ({ where, select }: any = {}) => {
      const list = Array.from(users.values()).filter((u) => matchWhere(u, where));
      return list.map((u) => pickSelect(u, select));
    }),
  },
  systemSetting: {
    findUnique: jest.fn(async ({ where }: any) => settings.get(where.key) || null),
    findMany: jest.fn(async () => Array.from(settings.values())),
    upsert: jest.fn(async ({ where, update, create }: any) => {
      const existing = settings.get(where.key);
      const next = existing
        ? { ...existing, ...update, updatedAt: new Date() }
        : { id: `set-${settings.size + 1}`, updatedAt: new Date(), ...create };
      settings.set(where.key, next);
      return next;
    }),
  },
  lead: {
    findFirst: jest.fn(async ({ where }: any) => {
      return Array.from(leads.values()).find((l) => matchWhere(l, where)) || null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const [id, l] of leads.entries()) {
        if (matchWhere(l, where)) {
          leads.set(id, { ...l, ...data });
          count++;
        }
      }
      return { count };
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const l = leads.get(where.id);
      const next = { ...l, ...data };
      leads.set(where.id, next);
      return next;
    }),
  },
  solarProposal: {
    findFirst: jest.fn(async ({ where }: any) => {
      return Array.from(proposals.values()).find((p) => matchWhere(p, where)) || null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const [id, p] of proposals.entries()) {
        if (matchWhere(p, where)) {
          proposals.set(id, { ...p, ...data });
          count++;
        }
      }
      return { count };
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const p = proposals.get(where.id);
      const next = { ...p, ...data };
      proposals.set(where.id, next);
      return next;
    }),
    aggregate: jest.fn(async ({ where }: any = {}) => {
      const list = Array.from(proposals.values()).filter((p) => matchWhere(p, where));
      const sum = list.reduce((s, p) => s + Number(p.totalCost || 0), 0);
      return { _sum: { totalCost: sum }, _avg: { totalCost: list.length ? sum / list.length : 0 } };
    }),
  },
  customer: {
    findFirst: jest.fn(async ({ where }: any = {}) => {
      const list = Array.from(customers.values()).filter((c) => matchWhere(c, where));
      return list[list.length - 1] || null;
    }),
    findUnique: jest.fn(async ({ where }: any) => customers.get(where.id) || null),
    create: jest.fn(async ({ data }: any) => {
      const c = { id: `cust-${customers.size + 1}`, createdAt: new Date(), ...data };
      customers.set(c.id, c);
      return c;
    }),
    count: jest.fn(async ({ where }: any = {}) =>
      Array.from(customers.values()).filter((c) => matchWhere(c, where)).length
    ),
  },
  invoice: {
    findFirst: jest.fn(async ({ where }: any = {}) => {
      const list = Array.from(invoices.values()).filter((i) => matchWhere(i, where));
      return list[list.length - 1] || null;
    }),
    findUnique: jest.fn(async ({ where }: any) => {
      const inv = invoices.get(where.id);
      if (!inv) return null;
      return {
        ...inv,
        customer: customers.get(inv.customerId) || null,
        payments: Array.from(payments.values()).filter((p) => p.invoiceId === inv.id),
      };
    }),
    findMany: jest.fn(async ({ where }: any = {}) => {
      return Array.from(invoices.values())
        .filter((i) => matchWhere(i, where))
        .map((i) => ({ ...i, customer: customers.get(i.customerId) || null }));
    }),
    create: jest.fn(async ({ data }: any) => {
      const inv = { id: `inv-${invoices.size + 1}`, createdAt: new Date(), ...data };
      invoices.set(inv.id, inv);
      return inv;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const existing = invoices.get(where.id);
      const next = { ...existing, ...data };
      invoices.set(where.id, next);
      return next;
    }),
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
    aggregate: jest.fn(async ({ where }: any = {}) => {
      const list = Array.from(invoices.values()).filter((i) => matchWhere(i, where));
      return {
        _sum: {
          totalAmount: list.reduce((s, i) => s + Number(i.totalAmount || 0), 0),
          dueAmount: list.reduce((s, i) => s + Number(i.dueAmount || 0), 0),
          paidAmount: list.reduce((s, i) => s + Number(i.paidAmount || 0), 0),
        },
        _count: { id: list.length },
      };
    }),
  },
  payment: {
    aggregate: jest.fn(async ({ where }: any = {}) => {
      const list = Array.from(payments.values()).filter((p) => matchWhere(p, where));
      return { _sum: { amount: list.reduce((s, p) => s + Number(p.amount || 0), 0) } };
    }),
    findMany: jest.fn(async ({ where }: any = {}) => Array.from(payments.values()).filter((p) => matchWhere(p, where))),
  },
  holiday: {
    findMany: jest.fn(async ({ where }: any = {}) =>
      Array.from(holidays.values()).filter((h) => matchWhere(h, where))
    ),
  },
  dailyAttendance: {
    findMany: jest.fn(async ({ where }: any = {}) => attendances.filter((a) => matchWhere(a, where))),
  },
  travelLog: {
    findFirst: jest.fn(async ({ where }: any) => {
      return Array.from(travelLogs.values()).find((t) => matchWhere(t, where)) || null;
    }),
    create: jest.fn(async ({ data }: any) => {
      const row = {
        id: `tl-${travelLogs.size + 1}`,
        createdAt: new Date(),
        ...data,
        user: pickSelect(users.get(data.userId), { id: true, name: true, role: true }),
      };
      travelLogs.set(row.id, row);
      return row;
    }),
  },
  visit: {
    findMany: jest.fn(async ({ where, select }: any) => {
      return visits.filter((v) => matchWhere(v, where)).map((v) => pickSelect(v, select));
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const found = visits.filter((v) => matchWhere(v, where));
      found.forEach((v) => Object.assign(v, data));
      return { count: found.length };
    }),
  },
  document: {
    create: jest.fn(async ({ data }: any) => {
      const d = { id: `doc-${documents.length + 1}`, ...data };
      documents.push(d);
      return d;
    }),
  },
  documentationChecklist: {
    create: jest.fn(async ({ data }: any) => {
      const c = { id: `chk-${checklists.length + 1}`, ...data };
      checklists.push(c);
      return c;
    }),
  },
  notification: {
    createMany: jest.fn(async ({ data }: any) => {
      notifications.push(...data);
      return { count: data.length };
    }),
  },
  timelineEvent: {
    create: jest.fn(async ({ data }: any) => {
      timelineEvents.push(data);
      return data;
    }),
    createMany: jest.fn(async ({ data }: any) => {
      timelineEvents.push(...data);
      return { count: data.length };
    }),
  },
};

jest.mock('../lib/clients', () => ({
  prisma: mockPrisma,
  getRedis: jest.fn(() => null),
  ensureRedisReady: jest.fn(async () => null),
  isRedisAvailable: jest.fn(() => false),
}));

jest.mock('../utils/s3', () => ({
  uploadBufferToS3: jest.fn(async (_buf: Buffer, filename: string) => `https://s3.mock/${filename}`),
  getPresignedUrl: jest.fn(async (key: string) => key),
  getObjectBuffer: jest.fn(async () => Buffer.from('pdf')),
}));

import { generateAccessToken } from '../utils/jwt';
import { errorHandler } from '../middlewares/errorHandler';
import { UserRole } from '@slar-crm/shared';
import adminRoutes from '../routes/admin.routes';
import invoiceRoutes from '../routes/invoice.routes';
import { accountsRouter } from '../routes/finance.routes';
import payrollRoutes from '../routes/payroll.routes';
import travelLogRoutes from '../routes/travel-log.routes';
import { markOverdueInvoicesDaily } from '../services/invoice-overdue.service';

const app = express();
app.use(express.json());
app.use('/api/admin', adminRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/accounts', accountsRouter);
app.use('/api/payroll', payrollRoutes);
app.use('/api/travel-logs', travelLogRoutes);
app.use(errorHandler);

const seedUsers = () => {
  users.clear();
  settings.clear();
  leads.clear();
  proposals.clear();
  customers.clear();
  invoices.clear();
  payments.clear();
  holidays.clear();
  attendances.length = 0;
  travelLogs.clear();
  visits.length = 0;
  documents.length = 0;
  checklists.length = 0;
  notifications.length = 0;
  timelineEvents.length = 0;

  users.set('admin-1', {
    id: 'admin-1',
    email: 'admin@test.local',
    name: 'Admin',
    role: UserRole.ADMIN,
    dealerId: null,
    isActive: true,
    monthlySalary: 60000,
    // Real users always have these; payroll counts a person's days from joining
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
  });
  users.set('sales-1', {
    id: 'sales-1',
    email: 'sales@test.local',
    name: 'Ravi Sales',
    role: UserRole.SALESPERSON,
    dealerId: null,
    isActive: true,
    monthlySalary: 30000,
    // Real users always have these; payroll counts a person's days from joining
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
  });
  users.set('acc-1', {
    id: 'acc-1',
    email: 'acc@test.local',
    name: 'Meera Acc',
    role: UserRole.ACCOUNTANT,
    dealerId: null,
    isActive: true,
    monthlySalary: 40000,
    // Real users always have these; payroll counts a person's days from joining
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
  });
};

const tokenFor = (u: any) =>
  generateAccessToken({
    id: u.id,
    role: u.role,
    dealerId: u.dealerId,
    zoneId: u.zoneId ?? null,
    name: u.name ?? 'Test User',
    tokenVersion: 0,
  });

describe('Phase 3: Money, Taxes, Subsidies, Overdue, Payroll & Petrol Claims', () => {
  beforeEach(() => {
    seedUsers();
  });

  test('refuses invoice/deal creation while company profile is missing, succeeds after admin sets it with per-item GST and subsidy options', async () => {
    leads.set('lead-1', {
      id: 'lead-1',
      name: 'Anita Sharma',
      phone: '9876543210',
      email: 'anita@example.com',
      address: '12 MG Road, Pune, Maharashtra, 411001',
      status: 'PROPOSAL',
      dealerId: null,
      assignedSalesperson: 'sales-1',
      customerId: null,
      systemKw: 3,
      schemeType: 'PM_SURYA_GHAR',
      projectType: 'RESIDENTIAL',
      createdBy: 'sales-1',
    });
    proposals.set('prop-1', {
      id: 'prop-1',
      leadId: 'lead-1',
      dealerId: null,
      systemSizeKw: 3,
      panelCount: 6,
      panelWattage: 540,
      panelBrand: 'Waaree',
      panelModel: 'Mono PERC',
      inverterBrand: 'Growatt',
      inverterModel: '3kW On-Grid',
      inverterCapacity: 3,
      roofType: 'RCC',
      structureType: 'Elevated GI',
      subsidyAmount: 78000,
      gstAmount: 0,
      totalCost: 228000,
      netCost: 150000,
      subsidyScheme: 'PM_SURYA_GHAR',
      status: 'ACCEPTED',
    });

    const salesToken = tokenFor(users.get('sales-1'));
    const adminToken = tokenFor(users.get('admin-1'));

    // Refused: company profile not configured
    const blocked = await request(app)
      .post('/api/invoices/close-deal/preview')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ leadId: 'lead-1', proposalId: 'prop-1' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error?.code).toBe('COMPANY_SETTINGS_MISSING');

    // Refused: milestones not summing to 100%
    const badMilestones = await request(app)
      .put('/api/admin/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        finance: {
          paymentMilestones: [{ label: 'Half', pct: 50 }],
        },
      });
    expect(badMilestones.status).toBe(400);

    // Configure company + custom per-item GST rates (12% panel, 18% inverter, 12% structure, 18% cable, 18% install) + 21 due days
    const saved = await request(app)
      .put('/api/admin/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        company: {
          name: 'Sungrid Solar Pvt Ltd',
          address: 'Plot 7, Baner, Pune 411045',
          gstin: '27AABCS1429B1ZS',
          pan: 'AABCS1429B',
          phone: '+91 9876543210',
          email: 'billing@sungrid.in',
          bankName: 'ICICI Bank',
          accountNo: '000905012345',
          ifsc: 'ICIC0000009',
          upiId: 'sungrid@icici',
        },
        finance: {
          gstPanelPct: 5,
          gstInverterPct: 18,
          gstStructurePct: 12,
          gstCablePct: 18,
          gstInstallPct: 18,
          deductSubsidyOnInvoice: true,
          invoiceDueDays: 21,
        },
      });
    expect(saved.status).toBe(200);

    // Allowed: close deal now creates customer & invoice with per-item GST, net subsidy & 21-day dueDate
    const closed = await request(app)
      .post('/api/invoices/close-deal')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ leadId: 'lead-1', proposalId: 'prop-1' });
    expect(closed.status).toBe(201);
    const inv = closed.body.data.invoice;
    const lines = closed.body.data.lineItems;
    expect(inv.dueDate).toBeDefined();
    expect(lines.some((l: any) => String(l.description).includes('Subsidy') && l.total === -78000)).toBe(true);
    expect(lines[0].gstPct).toBe(5);
    expect(lines[1].gstPct).toBe(18);
    expect(inv.totalAmount).toBe(150000);
    expect(inv.dueAmount).toBe(inv.totalAmount);

    // Toggle deductSubsidyOnInvoice=false on a second lead preview -> gross amount without subsidy deduction
    leads.set('lead-2', {
      id: 'lead-2',
      name: 'Vikram Patel',
      phone: '9876543211',
      address: '9 FC Road, Pune, Maharashtra, 411004',
      status: 'PROPOSAL',
      dealerId: null,
      assignedSalesperson: 'sales-1',
      customerId: null,
      createdBy: 'sales-1',
    });
    proposals.set('prop-2', { ...proposals.get('prop-1'), id: 'prop-2', leadId: 'lead-2' });
    await request(app)
      .put('/api/admin/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ finance: { deductSubsidyOnInvoice: false } });
    const grossPreview = await request(app)
      .post('/api/invoices/close-deal/preview')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ leadId: 'lead-2', proposalId: 'prop-2' });
    expect(grossPreview.status).toBe(200);
    expect(grossPreview.body.data.subsidyDeduction).toBe(0);
    expect(grossPreview.body.data.netPayable).toBe(228000);

    // Check sendInvoice returns honest Coming Soon message
    const sent = await request(app)
      .post(`/api/invoices/${inv.id}/send`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(sent.status).toBe(200);
    expect(sent.body.deliveryStatus).toBe('COMING_SOON');
    expect(invoices.get(inv.id).status).toBe('SENT');
  });

  test('finance summary sums dueAmount (not gross totalAmount) and overdue cron marks only past-due unpaid invoices', async () => {
    const accToken = tokenFor(users.get('acc-1'));
    const yesterday = new Date(Date.now() - 86400_000);
    const nextWeek = new Date(Date.now() + 7 * 86400_000);

    customers.set('cust-a', { id: 'cust-a', name: 'A', dealerId: null });
    // Partially paid overdue invoice: totalAmount 100k, paid 60k, due 40k
    invoices.set('inv-past', {
      id: 'inv-past',
      customerId: 'cust-a',
      status: 'PARTIAL',
      totalAmount: 100000,
      paidAmount: 60000,
      dueAmount: 40000,
      dueDate: yesterday,
      createdAt: yesterday,
    });
    // Future SENT invoice: due 25k (should stay SENT, still counts in outstanding, not overdue)
    invoices.set('inv-future', {
      id: 'inv-future',
      customerId: 'cust-a',
      status: 'SENT',
      totalAmount: 50000,
      paidAmount: 25000,
      dueAmount: 25000,
      dueDate: nextWeek,
      createdAt: new Date(),
    });
    // Fully paid past due invoice (should NEVER become overdue)
    invoices.set('inv-paid', {
      id: 'inv-paid',
      customerId: 'cust-a',
      status: 'PAID',
      totalAmount: 80000,
      paidAmount: 80000,
      dueAmount: 0,
      dueDate: yesterday,
      createdAt: yesterday,
    });

    const updatedCount = await markOverdueInvoicesDaily(new Date());
    expect(updatedCount).toBe(1);
    expect(invoices.get('inv-past').status).toBe('OVERDUE');
    expect(invoices.get('inv-future').status).toBe('SENT');
    expect(invoices.get('inv-paid').status).toBe('PAID');

    const summary = await request(app)
      .get('/api/accounts/summary')
      .set('Authorization', `Bearer ${accToken}`);
    expect(summary.status).toBe(200);
    // Total outstanding = 40k + 25k = 65k (NOT gross 150k), Overdue = 40k (NOT gross 100k)
    expect(summary.body.data.totalOutstanding).toBe(65000);
    expect(summary.body.data.overdueAmount).toBe(40000);
  });

  test('payroll deduplicates weekend holidays, skips future absences, separates weekend overtime, and credits half-days & paid leave', async () => {
    const accToken = tokenFor(users.get('acc-1'));
    // Fixed completed past month: January 2025 (31 days; Jan 1 2025 Wed; Saturdays/Sundays: Jan 4,5,11,12,18,19,25,26 -> 8 weekend days; Jan 26 is Sunday + Republic Day!)
    holidays.set('h-sun', { id: 'h-sun', date: '2025-01-26', name: 'Republic Day (Sunday)' });
    holidays.set('h-wed', { id: 'h-wed', date: '2025-01-01', name: 'New Year (Wednesday)' });
    // Expected working days = 31 - 8 weekends - 1 weekday holiday = 22 (NOT 21!)

    // Sales-1: 19 PRESENT on weekdays + 1 HALF_DAY (2025-01-02) + 1 PAID_LEAVE (2025-01-03) + 1 weekend work (2025-01-05 Sunday)
    const weekdayDates = [
      '2025-01-06', '2025-01-07', '2025-01-08', '2025-01-09', '2025-01-10',
      '2025-01-13', '2025-01-14', '2025-01-15', '2025-01-16', '2025-01-17',
      '2025-01-20', '2025-01-21', '2025-01-22', '2025-01-23', '2025-01-24',
      '2025-01-27', '2025-01-28', '2025-01-29', '2025-01-30',
    ];
    for (const d of weekdayDates) {
      attendances.push({ userId: 'sales-1', date: d, status: 'PRESENT' });
    }
    attendances.push({ userId: 'sales-1', date: '2025-01-02', status: 'HALF_DAY' });
    attendances.push({ userId: 'sales-1', date: '2025-01-03', status: 'PAID_LEAVE' });
    // Missed 2025-01-31 -> 1 missed weekday: half-day adds 0.5 absence, missing 31st adds 1.0? Wait:
    // Paid weekdays = 19 + 0.5 (half-day) + 1 (paid leave) = 20.5 out of 22 -> absentDays = 1.5!
    // Weekend work on 2025-01-05 -> goes to weekendHolidayDays = 1 & overtimePay, NOT reducing absentDays!
    attendances.push({ userId: 'sales-1', date: '2025-01-05', status: 'PRESENT' });

    const janRes = await request(app)
      .get('/api/payroll?month=1&year=2025')
      .set('Authorization', `Bearer ${accToken}`);
    expect(janRes.status).toBe(200);
    expect(janRes.body.data.stats.workingDays).toBe(22);
    expect(janRes.body.data.stats.weekdayHolidays).toBe(1);
    const salesRow = janRes.body.data.payroll.find((r: any) => r.userId === 'sales-1');
    expect(salesRow.presentDays).toBe(19);
    expect(salesRow.halfDays).toBe(1);
    expect(salesRow.paidLeaveDays).toBe(1);
    expect(salesRow.weekendHolidayDays).toBe(1);
    expect(salesRow.absentDays).toBe(1.5);
    expect(salesRow.overtimePay).toBeGreaterThan(0);

    // Future month (e.g. Jan 2099): elapsedWorkingDays = 0, so nobody has absentDays!
    const futureRes = await request(app)
      .get('/api/payroll?month=1&year=2099')
      .set('Authorization', `Bearer ${accToken}`);
    expect(futureRes.status).toBe(200);
    expect(futureRes.body.data.stats.elapsedWorkingDays).toBe(0);
    const futureSales = futureRes.body.data.payroll.find((r: any) => r.userId === 'sales-1');
    expect(futureSales.absentDays).toBe(0);
    expect(futureSales.deductions).toBe(0);
  });

  test('petrol claims enforce one non-rejected claim per day and tag stops against real visits', async () => {
    const salesToken = tokenFor(users.get('sales-1'));
    const today = new Date();
    // The India day: the UTC one is still yesterday until 5:30 in the morning
    const dateStr = new Date(today.getTime() + 5.5 * 3600_000).toISOString().split('T')[0];

    // Seed one checked-in visit at (18.5204, 73.8567) for sales-1 today
    visits.push({
      id: 'vis-1',
      assignedTo: 'sales-1',
      status: 'CHECKED_IN',
      scheduledAt: today,
      checkInAt: today,
      lat: 18.5204,
      lng: 73.8567,
      checkInLat: 18.5205,
      checkInLng: 73.8568,
      lead: { name: 'Verified Customer' },
      customer: null,
    });

    const createRes = await request(app)
      .post('/api/travel-logs')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        date: dateStr,
        stops: [
          { name: 'Checked-in Visit', lat: 18.5206, lng: 73.8569 },
          { name: 'Fake Stop', lat: 19.076, lng: 72.8777 },
        ],
      });
    expect(createRes.status).toBe(201);
    const stops = createRes.body.data.routeDetails;
    expect(stops[0].verificationStatus).toBe('VERIFIED');
    expect(stops[0].matchedVisitName).toBe('Verified Customer');
    expect(stops[1].verificationStatus).toBe('UNVERIFIED');

    // Second claim on the same day must be refused with 409
    const duplicateRes = await request(app)
      .post('/api/travel-logs')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        date: dateStr,
        stops: [
          { name: 'A', lat: 18.52, lng: 73.85 },
          { name: 'B', lat: 18.55, lng: 73.88 },
        ],
      });
    expect(duplicateRes.status).toBe(409);
  });
});

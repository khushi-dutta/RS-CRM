process.env.JWT_SECRET = 'test-jwt-secret-phase6';
process.env.DISABLE_REDIS = 'true';

import request from 'supertest';
import express from 'express';
import bcrypt from 'bcryptjs';
import { UserRole } from '@slar-crm/shared';
import { generateAccessToken } from '../utils/jwt';

const UUIDS = {
  admin: '10000000-0000-4000-8000-000000000001',
  caller: '10000000-0000-4000-8000-000000000002',
  sales: '10000000-0000-4000-8000-000000000003',
  doc: '10000000-0000-4000-8000-000000000004',
  warehouse: '10000000-0000-4000-8000-000000000005',
  installer: '10000000-0000-4000-8000-000000000006',
  accountant: '10000000-0000-4000-8000-000000000007',
  zone: '20000000-0000-4000-8000-000000000001',
  dealerOther: '30000000-0000-4000-8000-000000000009',
};

let seq = 0;
const nextUuid = () => {
  seq += 1;
  return `90000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
};

const users = new Map<string, any>();
const zones = new Map<string, any>();
const rawLeads = new Map<string, any>();
const leads = new Map<string, any>();
const proposals = new Map<string, any>();
const customers = new Map<string, any>();
const invoices = new Map<string, any>();
const payments = new Map<string, any>();
const checklists = new Map<string, any>();
const surveys = new Map<string, any>();
const bomItems = new Map<string, any>();
const stockItems = new Map<string, any>();
const stockTransactions: any[] = [];
const dispatches = new Map<string, any>();
const visits = new Map<string, any>();
const callLogs: any[] = [];
const attendanceLogs: any[] = [];
const timelineEvents: any[] = [];
const notifications: any[] = [];
const settings = new Map<string, any>();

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
    if (k === 'stockItem' && typeof v === 'object' && v) {
      const s = stockItems.get(obj.stockItemId);
      if (!s || !matchWhere(s, v)) return false;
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
      if ('endsWith' in v && (typeof val !== 'string' || !val.endsWith(String((v as any).endsWith)))) return false;
      if ('gte' in v && (val == null || Number(val) < Number((v as any).gte))) return false;
      if ('lte' in v && (val == null || Number(val) > Number((v as any).lte))) return false;
      if ('lt' in v && (val == null || Number(val) >= Number((v as any).lt))) return false;
      if ('gt' in v && Number(val ?? 0) <= Number((v as any).gt)) return false;
      if ('equals' in v) {
        if ((v as any).mode === 'insensitive') {
          if (String(val ?? '').toLowerCase() !== String((v as any).equals).toLowerCase()) return false;
        } else if (val !== (v as any).equals) {
          return false;
        }
      }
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
    if (!v) continue;
    if (k === 'docChecklist') out.docChecklist = Array.from(checklists.values()).find((c) => c.customerId === obj.id) || null;
    else if (k === 'siteSurveys') out.siteSurveys = Array.from(surveys.values()).filter((s) => s.customerId === obj.id);
    else if (k === 'bomItems') out.bomItems = Array.from(bomItems.values()).filter((b) => b.customerId === obj.id);
    else if (k === 'invoices') out.invoices = Array.from(invoices.values()).filter((i) => i.customerId === obj.id);
    else if (k === 'proposals') out.proposals = Array.from(proposals.values()).filter((p) => p.customerId === obj.id || p.leadId === obj.leadId);
    else if (k === 'visits') out.visits = Array.from(visits.values()).filter((vi) => vi.customerId === obj.id);
    else if (k === 'dispatches') out.dispatches = Array.from(dispatches.values()).filter((d) => d.customerId === obj.id);
    else if (k === 'timelineEvents') out.timelineEvents = timelineEvents.filter((e) => e.customerId === obj.id);
    else if (k === 'documentationUser') out.documentationUser = users.get(obj.assignedDocumentation) || null;
    else out[k] = obj[k];
  }
  return out;
};

const paginateList = (rows: any[], args: any = {}) => {
  const skip = args?.skip || 0;
  const take = args?.take;
  const sliced = take !== undefined ? rows.slice(skip, skip + take) : rows.slice(skip);
  if (args?.select) return sliced.map((r) => pickSelect(r, args.select));
  return sliced.map((r) => ({ ...r }));
};

const applyUpdate = (target: any, data: any) => {
  for (const [k, v] of Object.entries(data || {})) {
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('increment' in v) {
        target[k] = Number(target[k] || 0) + Number((v as any).increment);
        continue;
      }
      if ('decrement' in v) {
        target[k] = Number(target[k] || 0) - Number((v as any).decrement);
        continue;
      }
    }
    target[k] = v;
  }
  target.updatedAt = new Date();
  return { ...target };
};

const hydrateCustomer = (c: any, include?: any) => {
  if (!c) return null;
  const res: any = { ...c };
  if (!include) return res;
  if (include.zone) res.zone = zones.get(c.zoneId) || null;
  if (include.salesperson) res.salesperson = users.get(c.assignedSalesperson) || null;
  if (include.documentationUser) res.documentationUser = users.get(c.assignedDocumentation) || null;
  if (include.installationUser) res.installationUser = users.get(c.assignedInstallation) || null;
  if (include.accountant) res.accountant = users.get(c.assignedAccountant) || null;
  if (include.accountantUser) res.accountantUser = users.get(c.assignedAccountant) || null;
  if (include.docChecklist) res.docChecklist = Array.from(checklists.values()).find((x) => x.customerId === c.id) || null;
  if (include.siteSurveys) res.siteSurveys = Array.from(surveys.values()).filter((s) => s.customerId === c.id);
  if (include.bomItems) res.bomItems = Array.from(bomItems.values()).filter((b) => b.customerId === c.id);
  if (include.invoices) res.invoices = Array.from(invoices.values()).filter((i) => i.customerId === c.id);
  if (include.payments) res.payments = Array.from(payments.values()).filter((p) => p.customerId === c.id);
  if (include.proposals) res.proposals = Array.from(proposals.values()).filter((p) => p.customerId === c.id || p.leadId === c.leadId);
  if (include.dispatches) res.dispatches = Array.from(dispatches.values()).filter((d) => d.customerId === c.id);
  if (include.timelineEvents) res.timelineEvents = timelineEvents.filter((e) => e.customerId === c.id);
  return res;
};

const mockPrisma: any = {
  $use: jest.fn(),
  $transaction: jest.fn(async (fnOrArr: any) => (Array.isArray(fnOrArr) ? Promise.all(fnOrArr) : fnOrArr(mockPrisma))),
  $queryRaw: jest.fn(async () => [{ '?column?': 1 }]),
  user: {
    findUnique: jest.fn(async ({ where, select }: any) => {
      const u = where.id ? users.get(where.id) : Array.from(users.values()).find((x) => x.email === where.email);
      return pickSelect(u, select);
    }),
    findFirst: jest.fn(async ({ where, select }: any = {}) => {
      const u = Array.from(users.values()).find((x) => matchWhere(x, where));
      return pickSelect(u, select);
    }),
    findMany: jest.fn(async (args: any = {}) => {
      const rows = Array.from(users.values()).filter((u) => matchWhere(u, args?.where));
      return paginateList(rows, args);
    }),
    count: jest.fn(async ({ where }: any = {}) => Array.from(users.values()).filter((u) => matchWhere(u, where)).length),
    update: jest.fn(async ({ where, data }: any) => {
      const u = users.get(where.id);
      return u ? applyUpdate(u, data) : null;
    }),
  },
  zone: {
    findUnique: jest.fn(async ({ where }: any) => zones.get(where.id) || null),
    findMany: jest.fn(async () => Array.from(zones.values())),
  },
  rawLead: {
    create: jest.fn(async ({ data }: any) => {
      const r = { id: data.id || nextUuid(), status: 'NEW', createdAt: new Date(), updatedAt: new Date(), ...data };
      rawLeads.set(r.id, r);
      return { ...r };
    }),
    findFirst: jest.fn(async ({ where }: any = {}) => Array.from(rawLeads.values()).find((r) => matchWhere(r, where)) || null),
    findMany: jest.fn(async (args: any = {}) => paginateList(Array.from(rawLeads.values()).filter((r) => matchWhere(r, args?.where)), args)),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const r of rawLeads.values()) {
        if (matchWhere(r, where)) {
          applyUpdate(r, data);
          count++;
        }
      }
      return { count };
    }),
  },
  lead: {
    create: jest.fn(async ({ data }: any) => {
      const l = { id: data.id || nextUuid(), status: 'NEW', createdAt: new Date(), updatedAt: new Date(), ...data };
      leads.set(l.id, l);
      return { ...l };
    }),
    findFirst: jest.fn(async ({ where, include }: any = {}) => {
      const l = Array.from(leads.values()).find((x) => matchWhere(x, where));
      if (!l) return null;
      const out: any = { ...l };
      if (include?.zone) out.zone = zones.get(l.zoneId) || null;
      if (include?.salesperson) out.salesperson = users.get(l.assignedSalesperson) || null;
      return out;
    }),
    findMany: jest.fn(async (args: any = {}) => paginateList(Array.from(leads.values()).filter((l) => matchWhere(l, args?.where)), args)),
    update: jest.fn(async ({ where, data }: any) => {
      const l = leads.get(where.id);
      return l ? applyUpdate(l, data) : null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const l of leads.values()) {
        if (matchWhere(l, where)) {
          applyUpdate(l, data);
          count++;
        }
      }
      return { count };
    }),
  },
  visit: {
    create: jest.fn(async ({ data }: any) => {
      const v = { id: data.id || nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
      visits.set(v.id, v);
      return { ...v };
    }),
    findFirst: jest.fn(async ({ where }: any = {}) => Array.from(visits.values()).find((v) => matchWhere(v, where)) || null),
    findMany: jest.fn(async (args: any = {}) => {
      const rows = Array.from(visits.values()).filter((v) => matchWhere(v, args?.where));
      return paginateList(rows, args).map((v: any) => ({
        ...v,
        lead: v.leadId ? leads.get(v.leadId) || null : null,
        customer: v.customerId ? customers.get(v.customerId) || null : null,
        assignee: v.assignedTo ? users.get(v.assignedTo) || null : null,
      }));
    }),
    count: jest.fn(async ({ where }: any = {}) => Array.from(visits.values()).filter((v) => matchWhere(v, where)).length),
    update: jest.fn(async ({ where, data }: any) => {
      const v = visits.get(where.id);
      return v ? applyUpdate(v, data) : null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const v of visits.values()) {
        if (matchWhere(v, where)) {
          applyUpdate(v, data);
          count++;
        }
      }
      return { count };
    }),
  },
  solarProposal: {
    create: jest.fn(async ({ data }: any) => {
      const p = { id: data.id || nextUuid(), isActive: true, createdAt: new Date(), updatedAt: new Date(), ...data };
      proposals.set(p.id, p);
      return { ...p };
    }),
    findFirst: jest.fn(async ({ where }: any = {}) => Array.from(proposals.values()).find((p) => matchWhere(p, where)) || null),
    findMany: jest.fn(async (args: any = {}) => paginateList(Array.from(proposals.values()).filter((p) => matchWhere(p, args?.where)), args)),
    update: jest.fn(async ({ where, data }: any) => {
      const p = proposals.get(where.id);
      return p ? applyUpdate(p, data) : null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const p of proposals.values()) {
        if (matchWhere(p, where)) {
          applyUpdate(p, data);
          count++;
        }
      }
      return { count };
    }),
  },
  customer: {
    create: jest.fn(async ({ data }: any) => {
      const c = { id: data.id || nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
      customers.set(c.id, c);
      return { ...c };
    }),
    findFirst: jest.fn(async ({ where, include, select }: any = {}) => {
      const c = Array.from(customers.values()).find((x) => matchWhere(x, where));
      if (!c) return null;
      return select ? pickSelect(c, select) : hydrateCustomer(c, include);
    }),
    findUnique: jest.fn(async ({ where, include, select }: any = {}) => {
      const c = customers.get(where.id);
      if (!c) return null;
      return select ? pickSelect(c, select) : hydrateCustomer(c, include);
    }),
    findMany: jest.fn(async (args: any = {}) => {
      const rows = Array.from(customers.values()).filter((c) => matchWhere(c, args?.where));
      const skip = args?.skip || 0;
      const take = args?.take;
      const sliced = take !== undefined ? rows.slice(skip, skip + take) : rows.slice(skip);
      return sliced.map((c) => (args?.select ? pickSelect(c, args.select) : hydrateCustomer(c, args?.include)));
    }),
    count: jest.fn(async ({ where }: any = {}) => Array.from(customers.values()).filter((c) => matchWhere(c, where)).length),
    update: jest.fn(async ({ where, data }: any) => {
      const c = customers.get(where.id);
      return c ? applyUpdate(c, data) : null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const c of customers.values()) {
        if (matchWhere(c, where)) {
          applyUpdate(c, data);
          count++;
        }
      }
      return { count };
    }),
  },
  invoice: {
    create: jest.fn(async ({ data }: any) => {
      const inv = { id: data.id || nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
      invoices.set(inv.id, inv);
      return { ...inv };
    }),
    findFirst: jest.fn(async ({ where, orderBy }: any = {}) => {
      let rows = Array.from(invoices.values()).filter((i) => matchWhere(i, where));
      if (orderBy?.createdAt === 'desc') rows = rows.slice().reverse();
      return rows[0] ? { ...rows[0] } : null;
    }),
    findUnique: jest.fn(async ({ where }: any) => (invoices.get(where.id) ? { ...invoices.get(where.id) } : null)),
    findMany: jest.fn(async (args: any = {}) => {
      const rows = Array.from(invoices.values()).filter((i) => matchWhere(i, args?.where));
      return paginateList(rows, args).map((i: any) => ({ ...i, customer: customers.get(i.customerId) || null }));
    }),
    count: jest.fn(async ({ where }: any = {}) => Array.from(invoices.values()).filter((i) => matchWhere(i, where)).length),
    update: jest.fn(async ({ where, data }: any) => {
      const i = invoices.get(where.id);
      return i ? applyUpdate(i, data) : null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const i of invoices.values()) {
        if (matchWhere(i, where)) {
          applyUpdate(i, data);
          count++;
        }
      }
      return { count };
    }),
  },
  payment: {
    create: jest.fn(async ({ data, include }: any) => {
      const p = { id: data.id || nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
      payments.set(p.id, p);
      return {
        ...p,
        ...(include?.customer ? { customer: customers.get(p.customerId) || null } : {}),
        ...(include?.invoice ? { invoice: invoices.get(p.invoiceId) || null } : {}),
      };
    }),
    findMany: jest.fn(async (args: any = {}) => {
      const rows = Array.from(payments.values()).filter((p) => matchWhere(p, args?.where));
      return paginateList(rows, args).map((p: any) => ({
        ...p,
        customer: customers.get(p.customerId) || null,
        invoice: p.invoiceId ? invoices.get(p.invoiceId) || null : null,
      }));
    }),
    count: jest.fn(async ({ where }: any = {}) => Array.from(payments.values()).filter((p) => matchWhere(p, where)).length),
  },
  documentationChecklist: {
    create: jest.fn(async ({ data }: any) => {
      const c = {
        id: nextUuid(),
        pmSuryaStatus: 'PENDING',
        cmSchemeApplicable: false,
        cmSchemeStatus: 'PENDING',
        loanApplicable: false,
        loanStatus: 'NA',
        netMeteringStatus: 'PENDING',
        completedAt: null,
        ...data,
      };
      checklists.set(c.customerId, c);
      return { ...c };
    }),
    upsert: jest.fn(async ({ where, create, update }: any) => {
      let c = checklists.get(where.customerId);
      if (!c) {
        c = {
          id: nextUuid(),
          pmSuryaStatus: 'PENDING',
          cmSchemeApplicable: false,
          cmSchemeStatus: 'PENDING',
          loanApplicable: false,
          loanStatus: 'NA',
          netMeteringStatus: 'PENDING',
          completedAt: null,
          ...create,
        };
        checklists.set(where.customerId, c);
      } else {
        applyUpdate(c, update);
      }
      return { ...c };
    }),
    findUnique: jest.fn(async ({ where }: any) => (checklists.get(where.customerId) ? { ...checklists.get(where.customerId) } : null)),
    update: jest.fn(async ({ where, data }: any) => {
      const c = checklists.get(where.customerId);
      return c ? applyUpdate(c, data) : null;
    }),
  },
  siteSurvey: {
    findFirst: jest.fn(async ({ where }: any = {}) => Array.from(surveys.values()).find((s) => matchWhere(s, where)) || null),
    create: jest.fn(async ({ data }: any) => {
      const s = { id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
      surveys.set(s.id, s);
      return { ...s };
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const s = surveys.get(where.id);
      return s ? applyUpdate(s, data) : null;
    }),
  },
  bOMItem: {
    count: jest.fn(async ({ where }: any = {}) => Array.from(bomItems.values()).filter((b) => matchWhere(b, where)).length),
    findMany: jest.fn(async ({ where }: any = {}) => Array.from(bomItems.values()).filter((b) => matchWhere(b, where))),
    deleteMany: jest.fn(async ({ where }: any = {}) => {
      let count = 0;
      for (const [id, b] of bomItems.entries()) {
        if (matchWhere(b, where)) {
          bomItems.delete(id);
          count++;
        }
      }
      return { count };
    }),
    createMany: jest.fn(async ({ data }: any) => {
      for (const row of data) {
        const b = { id: nextUuid(), status: 'PENDING', ...row };
        bomItems.set(b.id, b);
      }
      return { count: data.length };
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const b = bomItems.get(where.id);
      return b ? applyUpdate(b, data) : null;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const b of bomItems.values()) {
        if (matchWhere(b, where)) {
          applyUpdate(b, data);
          count++;
        }
      }
      return { count };
    }),
  },
  stockItem: {
    findFirst: jest.fn(async ({ where }: any = {}) => Array.from(stockItems.values()).find((s) => matchWhere(s, where)) || null),
    findUnique: jest.fn(async ({ where }: any) => (stockItems.get(where.id) ? { ...stockItems.get(where.id) } : null)),
    findMany: jest.fn(async ({ where }: any = {}) => Array.from(stockItems.values()).filter((s) => matchWhere(s, where))),
    create: jest.fn(async ({ data }: any) => {
      const s = { id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
      stockItems.set(s.id, s);
      return { ...s };
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const s of stockItems.values()) {
        if (matchWhere(s, where)) {
          applyUpdate(s, data);
          count++;
        }
      }
      return { count };
    }),
  },
  stockTransaction: {
    create: jest.fn(async ({ data }: any) => {
      const t = { id: nextUuid(), createdAt: new Date(), ...data };
      stockTransactions.push(t);
      return { ...t };
    }),
  },
  dispatch: {
    create: jest.fn(async ({ data }: any) => {
      const d = { id: nextUuid(), createdAt: new Date(), updatedAt: new Date(), ...data };
      dispatches.set(d.id, d);
      return { ...d };
    }),
    findFirst: jest.fn(async ({ where }: any = {}) => {
      const d = Array.from(dispatches.values()).find((x) => matchWhere(x, where));
      if (!d) return null;
      return { ...d, customer: customers.get(d.customerId) || null };
    }),
    findMany: jest.fn(async ({ where }: any = {}) =>
      Array.from(dispatches.values())
        .filter((d) => matchWhere(d, where))
        .map((d) => ({ ...d, customer: customers.get(d.customerId) || null }))
    ),
    update: jest.fn(async ({ where, data }: any) => {
      const d = dispatches.get(where.id);
      return d ? applyUpdate(d, data) : null;
    }),
  },
  attendanceLog: {
    create: jest.fn(async ({ data }: any) => {
      const a = { id: nextUuid(), createdAt: new Date(), ...data };
      attendanceLogs.push(a);
      return { ...a };
    }),
  },
  callLog: {
    create: jest.fn(async ({ data }: any) => {
      const c = { id: nextUuid(), createdAt: new Date(), ...data };
      callLogs.push(c);
      return { ...c };
    }),
  },
  timelineEvent: {
    create: jest.fn(async ({ data }: any) => {
      const e = { id: nextUuid(), createdAt: new Date(), ...data };
      timelineEvents.push(e);
      return { ...e };
    }),
    createMany: jest.fn(async ({ data }: any) => {
      for (const row of data || []) timelineEvents.push({ id: nextUuid(), createdAt: new Date(), ...row });
      return { count: (data || []).length };
    }),
  },
  notification: {
    createMany: jest.fn(async ({ data }: any) => {
      for (const n of data) notifications.push({ id: nextUuid(), isRead: false, createdAt: new Date(), ...n });
      return { count: data.length };
    }),
  },
  systemSetting: {
    findUnique: jest.fn(async ({ where }: any) => settings.get(where.key) || null),
    findMany: jest.fn(async ({ where }: any = {}) => Array.from(settings.values()).filter((s) => matchWhere(s, where))),
    upsert: jest.fn(async ({ where, create, update }: any) => {
      const cur = settings.get(where.key);
      const val = cur ? { ...cur, ...update } : { id: nextUuid(), ...create };
      settings.set(where.key, val);
      return val;
    }),
  },
  dealer: {
    findMany: jest.fn(async () => []),
    count: jest.fn(async () => 0),
  },
  document: {
    create: jest.fn(async ({ data }: any) => ({ id: nextUuid(), ...data })),
    findMany: jest.fn(async () => []),
  },
  task: { findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
  auditLog: { findMany: jest.fn(async () => []), create: jest.fn(async () => ({})) },
};

jest.mock('../lib/clients', () => ({
  prisma: mockPrisma,
  redis: null,
  redisAvailable: false,
  emailQueue: null,
  whatsappQueue: null,
}));
jest.mock('../lib/socket', () => ({
  emitToDealer: jest.fn(),
  emitToUser: jest.fn(),
  initSocket: jest.fn(),
}));
jest.mock('../utils/s3', () => ({
  uploadToS3: jest.fn(async (key: string) => ({ key, url: `https://s3.mock/${key}` })),
  uploadBufferToS3: jest.fn(async (_buf: Buffer, key: string) => `https://s3.mock/${key}`),
  uploadBase64ToS3: jest.fn(async () => null),
  signedFileUrl: jest.fn(async (k: string) => `https://s3.mock/signed/${k}`),
}));

import authRoutes from '../routes/auth.routes';
import rawLeadRoutes from '../routes/rawLead.routes';
import visitRoutes from '../routes/visit.routes';
import proposalRoutes from '../routes/proposal.routes';
import invoiceRoutes from '../routes/invoice.routes';
import documentationRoutes from '../routes/documentation.routes';
import siteSurveyRoutes from '../routes/site-survey.routes';
import warehouseRoutes from '../routes/warehouse.routes';
import installationRoutes from '../routes/installation.routes';
import paymentRoutes from '../routes/payment.routes';
import customerRoutes from '../routes/customer.routes';
import adminRoutes from '../routes/admin.routes';
import userRoutes from '../routes/user.routes';
import { accountsRouter, invoicesRouter, paymentsRouter } from '../routes/finance.routes';
import { errorHandler } from '../middlewares/errorHandler';

const app = express();
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/raw-leads', rawLeadRoutes);
app.use('/api/visits', visitRoutes);
app.use('/api/proposals', proposalRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/invoices', invoicesRouter);
app.use('/api/payments', paymentRoutes);
app.use('/api/payments', paymentsRouter);
app.use('/api/accounts', accountsRouter);
app.use('/api/documentation', documentationRoutes);
app.use('/api/site-surveys', siteSurveyRoutes);
app.use('/api/warehouse', warehouseRoutes);
app.use('/api/installation', installationRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/users', userRoutes);
app.use(errorHandler);

const tokenFor = (u: any) =>
  generateAccessToken({
    id: u.id,
    role: u.role,
    dealerId: u.dealerId,
    zoneId: u.zoneId ?? null,
    name: u.name,
    tokenVersion: 0,
  });

describe('Phase 6: E2E Lifecycle, Access Rules, Pagination & Redis Resilience', () => {
  beforeEach(() => {
    seq = 0;
    users.clear();
    zones.clear();
    rawLeads.clear();
    leads.clear();
    proposals.clear();
    customers.clear();
    invoices.clear();
    payments.clear();
    checklists.clear();
    surveys.clear();
    bomItems.clear();
    stockItems.clear();
    stockTransactions.length = 0;
    dispatches.clear();
    visits.clear();
    callLogs.length = 0;
    attendanceLogs.length = 0;
    timelineEvents.length = 0;
    notifications.length = 0;
    settings.clear();

    const hash = bcrypt.hashSync('ValidPass#2026', 4);
    const seed = [
      { id: UUIDS.admin, email: 'admin@test.local', name: 'Admin User', role: UserRole.ADMIN },
      { id: UUIDS.caller, email: 'caller@test.local', name: 'Caller User', role: UserRole.CALLING_STAFF },
      { id: UUIDS.sales, email: 'sales@test.local', name: 'Sales User', role: UserRole.SALESPERSON, zoneId: UUIDS.zone },
      { id: UUIDS.doc, email: 'doc@test.local', name: 'Doc Officer', role: UserRole.DOCUMENTATION },
      { id: UUIDS.warehouse, email: 'wh@test.local', name: 'Warehouse Keeper', role: UserRole.WAREHOUSE },
      { id: UUIDS.installer, email: 'inst@test.local', name: 'Installer Tech', role: UserRole.INSTALLATION },
      { id: UUIDS.accountant, email: 'acc@test.local', name: 'Accounts Head', role: UserRole.ACCOUNTANT },
    ];
    for (const s of seed) {
      users.set(s.id, { dealerId: null, zoneId: null, isActive: true, password: hash, ...s });
    }
    zones.set(UUIDS.zone, { id: UUIDS.zone, name: 'North Delhi' });
    stockItems.set('stk-1', {
      id: 'stk-1',
      sku: 'PANEL-550',
      name: '550W Mono PERC Panel',
      category: 'PANEL',
      unit: 'Nos',
      quantity: 20,
      lowStockThreshold: 5,
      dealerId: null,
    });
    settings.set('COMPANY_PROFILE', {
      key: 'COMPANY_PROFILE',
      value: JSON.stringify({
        name: 'Slar Energy Pvt Ltd',
        address: 'Plot 12 Sector 18, Gurugram',
        gstin: '07AAACS1234F1Z5',
        pan: 'AAACS1234F',
        phone: '9876543210',
        email: 'billing@slarenergy.in',
        bankName: 'HDFC Bank',
        accountNo: '50200012345678',
        ifsc: 'HDFC0000123',
        upiId: 'slar@hdfcbank',
      }),
    });
  });

  test('runs complete lifecycle from raw lead -> Completed while enforcing access rules and document gate', async () => {
    // 1. Login + unauthorized checks
    const badLogin = await request(app).post('/api/auth/login').send({ email: 'sales@test.local', password: 'wrong' });
    expect(badLogin.status).toBe(401);

    const salesLogin = await request(app).post('/api/auth/login').send({ email: 'sales@test.local', password: 'ValidPass#2026' });
    expect(salesLogin.status).toBe(200);
    const salesToken = salesLogin.body.accessToken;

    const callerToken = tokenFor(users.get(UUIDS.caller));
    const docToken = tokenFor(users.get(UUIDS.doc));
    const whToken = tokenFor(users.get(UUIDS.warehouse));
    const instToken = tokenFor(users.get(UUIDS.installer));
    const accToken = tokenFor(users.get(UUIDS.accountant));
    const adminToken = tokenFor(users.get(UUIDS.admin));

    // Unauthenticated & forbidden checks
    const unauthRes = await request(app).get('/api/customers');
    expect(unauthRes.status).toBe(401);
    const forbiddenRaw = await request(app).get('/api/raw-leads').set('Authorization', `Bearer ${instToken}`);
    expect(forbiddenRaw.status).toBe(403);

    // 2. Raw lead -> Convert to Lead
    const rlRes = await request(app)
      .post('/api/raw-leads')
      .set('Authorization', `Bearer ${callerToken}`)
      .send({ name: 'Rohan Sharma', phone: '9811223344', city: 'New Delhi', address: 'B-12 Rohini' });
    expect(rlRes.status).toBe(201);
    const rawLeadId = rlRes.body.data.id;

    const convRes = await request(app)
      .post(`/api/raw-leads/${rawLeadId}/convert`)
      .set('Authorization', `Bearer ${callerToken}`)
      .send({ assignedSalesperson: UUIDS.sales, zoneId: UUIDS.zone, notes: 'Customer wants 5kW rooftop' });
    expect(convRes.status).toBe(201);
    const leadId = convRes.body.data.id;
    leads.get(leadId).lat = 28.6139;
    leads.get(leadId).lng = 77.209;

    // 3. Visit: schedule -> check-in -> outcome AGREED
    const vRes = await request(app)
      .post('/api/visits')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        leadId,
        visitType: 'SALES_VISIT',
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
        address: 'B-12 Rohini, New Delhi',
      });
    expect(vRes.status).toBe(201);
    const visitId = vRes.body.data.id;
    visits.get(visitId).lat = 28.6139;
    visits.get(visitId).lng = 77.209;

    const ciRes = await request(app)
      .post(`/api/visits/${visitId}/checkin`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ lat: 28.6139, lng: 77.209 });
    expect(ciRes.status).toBe(200);
    expect(ciRes.body.data.canCheckIn).toBe(true);

    const outRes = await request(app)
      .post(`/api/visits/${visitId}/outcome`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ outcome: 'AGREED', notes: 'Ready for proposal' });
    expect(outRes.status).toBe(200);

    // 4. Proposal -> Close deal
    const propRes = await request(app)
      .post('/api/proposals')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        leadId,
        systemSizeKw: 5.5,
        panelBrand: 'Waaree',
        panelModel: 'W-550',
        panelCount: 10,
        panelWattage: 550,
        inverterBrand: 'Growatt',
        inverterModel: 'MIN-5000',
        inverterCapacity: 5,
        totalCost: 278000,
        subsidyAmount: 78000,
        netCost: 200000,
        subsidyScheme: 'PM_SURYA_GHAR',
      });
    expect(propRes.status).toBe(201);
    const proposalId = propRes.body.data.id;

    const closeRes = await request(app)
      .post('/api/invoices/close-deal')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ leadId, proposalId });
    expect(closeRes.status).toBe(201);
    const customerId = closeRes.body.data.customer.id;
    const invoiceId = closeRes.body.data.invoice.id;

    // Assign installer via Admin
    customers.get(customerId).assignedInstallation = UUIDS.installer;

    // 5. Survey MUST wait until documents are approved
    const surveyPayload = {
      customerId,
      roofType: 'RCC',
      roofDimensions: { length: 12, width: 8, shadowArea: 0, condition: 'GOOD' },
      panelCount: 10,
      inverterCount: 1,
      inverterModel: 'Growatt MIN-5000',
      items: [{ sku: 'PANEL-550', itemName: '550W Mono PERC Panel', category: 'PANEL', quantity: 10, unit: 'Nos' }],
    };
    const earlySurvey = await request(app)
      .post('/api/site-surveys')
      .set('Authorization', `Bearer ${instToken}`)
      .send(surveyPayload);
    expect(earlySurvey.status).toBe(409);
    expect(earlySurvey.body.error.code).toBe('DOCUMENTATION_PENDING');

    // Documentation officer approves checklist
    const docUpdate = await request(app)
      .patch(`/api/documentation/checklist/${customerId}`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({ pmSuryaStatus: 'APPROVED', netMeteringStatus: 'APPROVED' });
    expect(docUpdate.status).toBe(200);
    expect(docUpdate.body.data.completedAt).toBeTruthy();

    // 6. Site Survey succeeds after document approval
    const surveyOk = await request(app)
      .post('/api/site-surveys')
      .set('Authorization', `Bearer ${instToken}`)
      .send(surveyPayload);
    expect(surveyOk.status).toBe(200);

    // Non-warehouse user cannot dispatch
    const forbiddenDispatch = await request(app)
      .post(`/api/warehouse/dispatch/${customerId}`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(forbiddenDispatch.status).toBe(403);

    // 7. Warehouse dispatch -> Stock decremented -> Installer confirms delivery -> Installer completes install
    const dispRes = await request(app)
      .post(`/api/warehouse/dispatch/${customerId}`)
      .set('Authorization', `Bearer ${whToken}`);
    expect(dispRes.status).toBe(200);
    const dispatchId = dispRes.body.data.id;
    expect(stockItems.get('stk-1').quantity).toBe(10);

    const confRes = await request(app)
      .post(`/api/installation/dispatches/${dispatchId}/confirm`)
      .set('Authorization', `Bearer ${instToken}`)
      .send({ delivered: true, notes: 'All 10 panels arrived intact' });
    expect(confRes.status).toBe(200);
    expect(confRes.body.data.status).toBe('DELIVERED');

    const instRes = await request(app)
      .post(`/api/installation/${customerId}/complete`)
      .set('Authorization', `Bearer ${instToken}`)
      .send({ notes: 'Earthing and net metering complete', checks: ['structures', 'panels', 'wiring', 'inverter', 'testing', 'demo'] });
    expect(instRes.status).toBe(200);
    expect(customers.get(customerId).status).toBe('INSTALLATION_DONE');

    // Installer cannot record payment; Accountant can record full payment -> Customer COMPLETED
    const forbiddenPay = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${instToken}`)
      .send({ customerId, invoiceId, amount: 200000, mode: 'NEFT', milestone: 'FINAL' });
    expect(forbiddenPay.status).toBe(403);

    const payRes = await request(app)
      .post('/api/payments')
      .set('Authorization', `Bearer ${accToken}`)
      .send({ customerId, invoiceId, amount: 200000, mode: 'NEFT', milestone: 'FINAL' });
    expect(payRes.status).toBe(201);
    expect(invoices.get(invoiceId).status).toBe('PAID');
    expect(customers.get(customerId).status).toBe('COMPLETED');

    // Health check reports degraded Redis gracefully without throwing
    const healthRes = await request(app).get('/api/admin/health').set('Authorization', `Bearer ${adminToken}`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.db).toBe('CONNECTED');
    expect(healthRes.body.data.redis).toBe('DISABLED');
  });

  test('enforces bounded pagination across invoices, payments, users, customers, and visits', async () => {
    const adminToken = tokenFor(users.get(UUIDS.admin));
    const accToken = tokenFor(users.get(UUIDS.accountant));

    for (let i = 1; i <= 5; i++) {
      const cId = nextUuid();
      customers.set(cId, {
        id: cId,
        customerCode: `CUST-2026-000${i}`,
        name: `Cust ${i}`,
        phone: `999000000${i}`,
        status: 'ACTIVE',
        zoneId: UUIDS.zone,
        assignedSalesperson: UUIDS.sales,
        dealerId: null,
        createdAt: new Date(),
      });
      const invId = nextUuid();
      invoices.set(invId, {
        id: invId,
        invoiceNumber: `INV-2026-000${i}`,
        customerId: cId,
        totalAmount: 100000,
        paidAmount: 50000,
        dueAmount: 50000,
        status: 'PARTIAL',
        createdAt: new Date(),
      });
      const payId = nextUuid();
      payments.set(payId, {
        id: payId,
        customerId: cId,
        invoiceId: invId,
        amount: 50000,
        mode: 'UPI',
        milestone: 'BOOKING',
        paymentDate: new Date(),
      });
      const vId = nextUuid();
      visits.set(vId, {
        id: vId,
        customerId: cId,
        visitType: 'SITE_SURVEY',
        status: 'SCHEDULED',
        assignedTo: UUIDS.installer,
        scheduledAt: new Date(),
      });
    }

    const endpoints = [
      { url: '/api/admin/users?page=2&limit=2', token: adminToken, expectedTotal: 7 },
      { url: '/api/users?page=2&limit=2', token: adminToken, expectedTotal: 7 },
      { url: '/api/customers?page=2&limit=2', token: adminToken, expectedTotal: 5 },
      { url: '/api/visits?page=2&limit=2', token: adminToken, expectedTotal: 5 },
      { url: '/api/invoices?page=2&limit=2', token: accToken, expectedTotal: 5 },
      { url: '/api/payments/report?page=2&limit=2', token: accToken, expectedTotal: 5 },
    ];

    for (const ep of endpoints) {
      const res = await request(app).get(ep.url).set('Authorization', `Bearer ${ep.token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeLessThanOrEqual(2);
      expect(res.body.pagination).toEqual({
        page: 2,
        limit: 2,
        total: ep.expectedTotal,
        totalPages: Math.ceil(ep.expectedTotal / 2),
      });
    }
  });

  test('Redis client handles downtime without crashing and configures bounded reconnect backoff', () => {
    jest.isolateModules(() => {
      const EventEmitter = require('events');
      let lastOptions: any = null;
      const emitter = new EventEmitter();
      jest.doMock('ioredis', () =>
        jest.fn().mockImplementation((_url: string, opts: any) => {
          lastOptions = opts;
          return Object.assign(emitter, {
            status: 'connecting',
            connect: jest.fn(async () => {}),
            ping: jest.fn(async () => 'PONG'),
          });
        })
      );
      jest.doMock('@prisma/client', () => ({
        PrismaClient: jest.fn(() => mockPrisma),
      }));
      jest.doMock('bullmq', () => ({
        Queue: jest.fn(),
      }));

      jest.dontMock('../lib/clients');
      process.env.DISABLE_REDIS = 'false';
      process.env.REDIS_URL = 'redis://localhost:6379';
      const clients = jest.requireActual('../lib/clients');

      expect(typeof lastOptions.retryStrategy).toBe('function');
      expect(lastOptions.retryStrategy(1)).toBe(1000);
      expect(lastOptions.retryStrategy(50)).toBe(30000);

      emitter.emit('error', new Error('ECONNREFUSED'));
      expect(clients.redisAvailable).toBe(false);

      emitter.emit('ready');
      expect(clients.redisAvailable).toBe(true);

      emitter.emit('close');
      expect(clients.redisAvailable).toBe(false);

      emitter.emit('ready');
      expect(clients.redisAvailable).toBe(true);

      emitter.emit('end');
      expect(clients.redisAvailable).toBe(false);

      process.env.DISABLE_REDIS = 'true';
    });
  });
});

process.env.JWT_SECRET = 'test-jwt-secret-solar-projects';
process.env.DISABLE_REDIS = 'true';

import express from 'express';
import request from 'supertest';

const leads = [
  { id: 'lead-a', dealerId: null, assignedSalesperson: 'sales-1' },
  { id: 'lead-b', dealerId: null, assignedSalesperson: 'sales-2' },
  { id: 'lead-d', dealerId: 'dealer-1', assignedSalesperson: 'sales-3' },
];
let projects: any[] = [];

const mockPrisma: any = {
  lead: {
    findFirst: jest.fn(async ({ where }: any) =>
      leads.find((l: any) => Object.entries(where).every(([key, value]) => l[key] === value)) ?? null),
  },
  solarProject: {
    findUnique: jest.fn(async ({ where }: any) => projects.find((p) => p.id === where.id) ?? null),
    findMany: jest.fn(async ({ where }: any) => projects.filter((p) =>
      where.createdById ? p.createdById === where.createdById : p.designData.leadId === where.designData.equals)),
    create: jest.fn(async ({ data }: any) => {
      const project = { id: `p-${projects.length + 1}`, updatedAt: new Date(), ...data };
      projects.push(project);
      return project;
    }),
    update: jest.fn(async ({ where, data }: any) => Object.assign(projects.find((p) => p.id === where.id), data)),
  },
};
jest.mock('../lib/clients', () => ({ prisma: mockPrisma }));

let user: any;
jest.mock('../middlewares/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.user = user; next(); },
}));

import routes from '../routes/solar-project.routes';
import { errorHandler } from '../middlewares/errorHandler';

const app = express();
app.use(express.json());
app.use('/solar-projects', routes);
app.use(errorHandler);

const sales1 = { id: 'sales-1', role: 'SALESPERSON', dealerId: null };
const sales2 = { id: 'sales-2', role: 'SALESPERSON', dealerId: null };
const admin = { id: 'admin', role: 'ADMIN', dealerId: null };
const warehouse = { id: 'store', role: 'WAREHOUSE', dealerId: null };
const dealer = { id: 'dealer-user', role: 'DEALER_ADMIN', dealerId: 'dealer-1' };
const design = { lat: 28.6, lng: 77.2, designData: { roofs: [] } };
const save = (body: any) => request(app).post('/solar-projects').send(body);

beforeEach(() => {
  projects = [];
  user = sales1;
});

describe('3D designs', () => {
  it('saves a design for the salesperson’s own lead, updates it, and lists it', async () => {
    const first = await save({ ...design, leadId: 'lead-a', name: 'Roof' });
    expect(first.status).toBe(200);
    const id = first.body.data.project.id;
    const second = await save({ ...design, id, designData: { roofs: [1] } });
    expect(second.body.data.project.id).toBe(id);
    expect(projects).toHaveLength(1);
    expect(projects[0].designData).toEqual({ roofs: [1], leadId: 'lead-a' });
    const list = await request(app).get('/solar-projects?leadId=lead-a');
    expect(list.body.data.map((p: any) => p.id)).toEqual([id]);
  });

  it('refuses a lead of another salesperson, when saving and when listing', async () => {
    expect((await save({ ...design, leadId: 'lead-b' })).status).toBe(404);
    expect((await request(app).get('/solar-projects?leadId=lead-b')).status).toBe(404);
    expect(projects).toHaveLength(0);
  });

  it('does not trust a lead written inside the design', async () => {
    await save({ ...design, designData: { leadId: 'lead-b' } });
    expect(projects[0].designData.leadId).toBeNull();
  });

  it('keeps a design on its lead', async () => {
    const { body } = await save({ ...design, leadId: 'lead-a' });
    user = admin;
    await save({ ...design, id: body.data.project.id, leadId: 'lead-b' });
    expect(projects[0].designData.leadId).toBe('lead-a');
  });

  it('opens a lead’s design for the office, and for nobody else', async () => {
    const { body } = await save({ ...design, leadId: 'lead-a' });
    const url = `/solar-projects/${body.data.project.id}`;
    user = admin;
    expect((await request(app).get(url)).status).toBe(200);
    for (const other of [sales2, dealer]) {
      user = other;
      expect((await request(app).get(url)).status).toBe(404);
      expect((await save({ ...design, id: body.data.project.id })).status).toBe(404);
    }
    user = warehouse;
    expect((await request(app).get(url)).status).toBe(403);
  });

  it('keeps a design without a lead to its maker', async () => {
    const { body } = await save(design);
    user = admin;
    expect((await request(app).get(`/solar-projects/${body.data.project.id}`)).status).toBe(403);
    expect((await request(app).get('/solar-projects')).body.data).toEqual([]);
  });

  it('refuses a design without a place', async () => {
    expect((await save({ designData: {} })).status).toBe(400);
  });
});

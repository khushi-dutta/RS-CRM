import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { app } from '../index';
import { prisma } from '../lib/clients';

const withDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;

withDatabase('Solar Studio project persistence', () => {
  const dealerIds = [randomUUID(), randomUUID()];
  const ownerIds = [randomUUID(), randomUUID()];
  const draftId = randomUUID();
  const accounts = ownerIds.map(id => id + '@example.invalid');
  const password = 'Synthetic-' + randomUUID();
  const designData = {
    roofs: [{ id: 'synthetic-roof', vertices: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }] }],
    subArrays: [{ id: 'synthetic-array', modules: [{ id: 'synthetic-module', x: 40, y: 20 }] }],
    projectConfig: { type: 'residential', defaultModuleId: 'res400', defaultInverterId: 'res3kw' },
    site: { address: 'Synthetic site', elevation: 22 },
  };
  const draft = { draftId, name: 'Synthetic Solar Studio', lat: 0, lng: 77.2, designData };
  let ownerToken: string;
  let otherToken: string;

  beforeAll(async () => {
    await prisma.dealer.createMany({ data: dealerIds.map(id => ({
      id, companyName: 'Synthetic dealer ' + id, contactName: 'Synthetic contact',
      phone: '0000000000', email: id + '@example.invalid', address: 'Synthetic address',
    })) });
    const passwordHash = await bcrypt.hash(password, 4);
    await prisma.user.createMany({ data: ownerIds.map((id, i) => ({
      id, name: 'Synthetic Solar Studio owner', email: accounts[i], password: passwordHash,
      role: 'DEALER_ADMIN', dealerId: dealerIds[i], isActive: true,
    })) });
    const login = async (email: string) => {
      const reply = await request(app).post('/api/auth/login').send({ email, password }).expect(200);
      return reply.body.accessToken as string;
    };
    [ownerToken, otherToken] = await Promise.all(accounts.map(login));
  });

  afterAll(async () => {
    await prisma.solarProject.deleteMany({ where: { createdById: { in: ownerIds } } });
    await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    await prisma.dealer.deleteMany({ where: { id: { in: dealerIds } } });
    await prisma.$disconnect();
  });

  test('saves and reloads the same roof, panels, and site for the signed-in owner', async () => {
    const created = await request(app).post('/api/solar-projects').set('Authorization', 'Bearer ' + ownerToken).send(draft).expect(200);
    expect(created.body.data.project.id).toBe(draftId);
    const loaded = await request(app).get('/api/solar-projects/' + draftId).set('Authorization', 'Bearer ' + ownerToken).expect(200);
    expect(loaded.body.data.project).toMatchObject({ name: draft.name, lat: draft.lat, lng: draft.lng, designData });
  });

  test('retries the same first save and updates without creating another project', async () => {
    for (const payload of [draft, { ...draft, id: draftId, name: 'Updated solar project' }]) {
      const reply = await request(app).post('/api/solar-projects').set('Authorization', 'Bearer ' + ownerToken).send(payload).expect(200);
      expect(reply.body.data.project.id).toBe(draftId);
      expect(reply.body.data.project.name).toBe(payload.name);
    }
    expect(await prisma.solarProject.count({ where: { createdById: ownerIds[0] } })).toBe(1);
  });

  test('rejects unauthorized and cross-dealer reads, updates, and draft retries', async () => {
    await request(app).get('/api/solar-projects/' + draftId).expect(401);
    await request(app).post('/api/solar-projects').send(draft).expect(401);
    const bearer = 'Bearer ' + otherToken;
    await request(app).get('/api/solar-projects/' + draftId).set('Authorization', bearer).expect(403);
    await request(app).post('/api/solar-projects').set('Authorization', bearer).send({ ...draft, id: draftId }).expect(403);
    await request(app).post('/api/solar-projects').set('Authorization', bearer).send(draft).expect(403);
    expect(await prisma.solarProject.count({ where: { createdById: ownerIds[1] } })).toBe(0);
  });

  test('rejects an expired session and leaves the saved project unchanged', async () => {
    const claims = jwt.decode(ownerToken) as jwt.JwtPayload;
    const expiredToken = jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET!);
    const expired = await request(app).post('/api/solar-projects').set('Authorization', 'Bearer ' + expiredToken)
      .send({ ...draft, id: draftId, name: 'Unauthenticated edit' }).expect(401);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
    expect((await prisma.solarProject.findUniqueOrThrow({ where: { id: draftId } })).name).toBe('Updated solar project');
  });
});

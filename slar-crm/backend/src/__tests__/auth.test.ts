import request from 'supertest';
import { app } from '../index';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const prisma = new PrismaClient();

// Needs a database: set TEST_DATABASE_URL (see jest.setup.js)
const describeWithDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;

let testUserId: string;

beforeAll(async () => {
  if (!process.env.TEST_DATABASE_URL) return;
  // Try to clear any existing test user if DB is connected
  await prisma.user.deleteMany({ where: { email: 'testauth@slarcrm.com' } });

  const password = await bcrypt.hash('password123', 10);
  const user = await prisma.user.create({
    data: {
      email: 'testauth@slarcrm.com',
      password,
      name: 'Test Auth',
      role: 'SALESPERSON',
      isActive: true,
    }
  });
  testUserId = user.id;
});

afterAll(async () => {
  if (!process.env.TEST_DATABASE_URL) return;
  if(testUserId) {
    await prisma.user.delete({ where: { id: testUserId } });
  }
  await prisma.$disconnect();
});

describeWithDatabase('Auth Endpoints', () => {
  let accessToken: string;
  let refreshToken: string;

  it('should login successfully with correct credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'testauth@slarcrm.com', password: 'password123' })
      .expect(200);

    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    
    accessToken = res.body.accessToken;
    refreshToken = res.body.refreshToken;
  });

  it('should fail login with wrong password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'testauth@slarcrm.com', password: 'wrongpassword' })
      .expect(401);

    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('should fail when using an expired access token', async () => {
    // Generate manually expired token
    const expiredToken = jwt.sign({ id: testUserId, role: 'SALESPERSON', name: 'Test Auth', dealerId: null, zoneId: null }, process.env.JWT_SECRET || 'secret', { expiresIn: '-1s' });
    
    const res = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);

    // The screens use this code to know that they can refresh the session
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('should refresh token successfully', async () => {
    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken })
      .expect(200);

    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    expect(res.body.refreshToken).not.toBe(refreshToken);

    accessToken = res.body.accessToken;
    refreshToken = res.body.refreshToken;
  });

  it('should fail refresh with invalid refresh token', async () => {
    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken: 'invalid_token' })
      .expect(401);

    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('should logout successfully', async () => {
    await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    // Neither token works any more
    await request(app)
      .post('/api/auth/refresh')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken })
      .expect(401);
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`).expect(401);
  });
});

import request from 'supertest';
import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createServer } from 'http';
import { io as ioClient, Socket as ClientSocket } from 'socket.io-client';

// Set env before importing app modules
process.env.JWT_SECRET = 'test-jwt-secret-phase1';
process.env.DISABLE_REDIS = 'true';
process.env.GOOGLE_MAPS_API_KEY = 'fake-google-key';
process.env.META_WHATSAPP_APP_SECRET = 'wa-secret';
process.env.SENDGRID_WEBHOOK_VERIFICATION_KEY = 'sg-secret';

// In-memory stand-in DB
const users = new Map<string, any>();
const settings = new Map<string, any>();
const travelLogs = new Map<string, any>();

const mockPrisma: any = {
  $use: jest.fn(),
  $transaction: jest.fn(async (fn: any) => fn(mockPrisma)),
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
    create: jest.fn(async ({ data }: any) => {
      const u = { id: `user-${users.size + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
      users.set(u.id, u);
      return { ...u };
    }),
    update: jest.fn(async ({ where, data, select }: any) => {
      const existing = users.get(where.id);
      if (!existing) throw new Error('Not found');
      const updated = { ...existing, ...data, updatedAt: new Date() };
      users.set(where.id, updated);
      if (!select) return { ...updated };
      const out: any = {};
      for (const k of Object.keys(select)) if (select[k]) out[k] = updated[k];
      return out;
    }),
    // A colleague who could take over work reports how much open work they have
    findMany: jest.fn(async ({ select }: any = {}) =>
      Array.from(users.values()).map((u) => (select?._count ? { ...u, _count: { salesLeads: 0, tasksAssigned: 0 } } : u))),
  },
  // Open work moved to a colleague when someone is deactivated: none in these tests
  lead: { count: jest.fn(async () => 0), updateMany: jest.fn(async () => ({ count: 0 })) },
  visit: { count: jest.fn(async () => 0), updateMany: jest.fn(async () => ({ count: 0 })) },
  task: { updateMany: jest.fn(async () => ({ count: 0 })) },
  rawLead: { updateMany: jest.fn(async () => ({ count: 0 })) },
  teamHierarchy: { findUnique: jest.fn(async () => null) },
  notification: { create: jest.fn(async ({ data }: any) => ({ id: 'n-1', ...data })) },
  timelineEvent: { create: jest.fn(async ({ data }: any) => ({ id: 'e-1', ...data })) },
  systemSetting: {
    findUnique: jest.fn(async ({ where }: any) => settings.get(where.key) || null),
    upsert: jest.fn(async ({ where, update, create }: any) => {
      const existing = settings.get(where.key);
      const next = existing ? { ...existing, ...update } : { id: `set-${settings.size + 1}`, ...create };
      settings.set(where.key, next);
      return next;
    }),
    findMany: jest.fn(async ({ where }: any = {}) => {
      const all = Array.from(settings.values());
      if (where?.key?.not?.startsWith) {
        return all.filter((s) => !s.key.startsWith(where.key.not.startsWith));
      }
      return all;
    }),
  },
  customer: {
    updateMany: jest.fn(async () => ({ count: 0 })),
    count: jest.fn(async () => 0),
  },
  travelLog: {
    findMany: jest.fn(async () => Array.from(travelLogs.values())),
    findUnique: jest.fn(async ({ where }: any) => travelLogs.get(where.id) || null),
  },
};

jest.mock('../lib/clients', () => ({
  prisma: mockPrisma,
  redis: null,
  redisAvailable: false,
  emailQueue: { add: jest.fn() },
  whatsappQueue: { add: jest.fn() },
}));

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    get: jest.fn(async () => ({ data: Buffer.from('TIFFDATA') })),
    post: jest.fn(async () => ({ data: {} })),
  },
}));

const axios = require('axios').default;
const authRoutes = require('../routes/auth.routes').default;
const adminRoutes = require('../routes/admin.routes').default;
const dealerRoutes = require('../routes/dealer.routes').default;
const googleMapsRoutes = require('../routes/google-maps.routes').default;
const travelLogRoutes = require('../routes/travel-log.routes').default;
const systemSettingRoutes = require('../routes/system-setting.routes').default;
const webhookRoutes = require('../routes/webhook.routes').default;
const { errorHandler } = require('../middlewares/errorHandler');
const { apiLimiter } = require('../middlewares/rateLimiter');
const { isAllowedOrigin } = require('../utils/cors');
const { initSocket, broadcastEntityUpdate } = require('../lib/socket');
const { generateAccessToken } = require('../utils/jwt');

function buildTestApp() {
  const testApp = express();
  testApp.set('trust proxy', 1);
  testApp.use(express.json({
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  }));
  testApp.use('/api', apiLimiter);
  testApp.use('/api/auth', authRoutes);
  testApp.use('/api/admin', adminRoutes);
  testApp.use('/api/dealer', dealerRoutes);
  testApp.use('/api/google-maps', googleMapsRoutes);
  testApp.use('/api/travel-logs', travelLogRoutes);
  testApp.use('/api/system-settings', systemSettingRoutes);
  testApp.use('/api/webhooks', webhookRoutes);
  testApp.use(errorHandler);
  return testApp;
}

describe('Phase 1 Security Verification', () => {
  const testApp = buildTestApp();
  let adminId: string;
  let salesId: string;
  let dealerAdminId: string;
  let dealerStaffId: string;

  beforeEach(async () => {
    users.clear();
    settings.clear();
    travelLogs.clear();
    jest.clearAllMocks();

    const pwHash = await bcrypt.hash('StrongPass1', 10);
    adminId = 'admin-1';
    users.set(adminId, {
      id: adminId,
      email: 'admin@test.com',
      password: pwHash,
      name: 'Admin User',
      role: 'ADMIN',
      dealerId: null,
      zoneId: null,
      isActive: true,
    });

    salesId = 'sales-1';
    users.set(salesId, {
      id: salesId,
      email: 'sales@test.com',
      password: pwHash,
      name: 'Sales User',
      role: 'SALESPERSON',
      dealerId: 'dealer-1',
      zoneId: 'zone-1',
      isActive: true,
    });

    dealerAdminId = 'dadmin-1';
    users.set(dealerAdminId, {
      id: dealerAdminId,
      email: 'dadmin@test.com',
      password: pwHash,
      name: 'Dealer Admin',
      role: 'DEALER_ADMIN',
      dealerId: 'dealer-1',
      zoneId: null,
      isActive: true,
    });

    dealerStaffId = 'dstaff-1';
    users.set(dealerStaffId, {
      id: dealerStaffId,
      email: 'dstaff@test.com',
      password: pwHash,
      name: 'Dealer Staff',
      role: 'DEALER_STAFF',
      dealerId: 'dealer-1',
      zoneId: null,
      isActive: true,
    });
  });

  describe('Auth refresh, session invalidation, password change, and hash omission', () => {
    it('reloads current role/dealer on refresh and refuses inactive users', async () => {
      const loginRes = await request(testApp)
        .post('/api/auth/login')
        .send({ email: 'sales@test.com', password: 'StrongPass1' })
        .expect(200);

      // Update user role & dealer in DB before refresh
      users.set(salesId, { ...users.get(salesId), role: 'PROJECT_HEAD', dealerId: 'dealer-2' });

      const refreshRes = await request(testApp)
        .post('/api/auth/refresh')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .send({ refreshToken: loginRes.body.refreshToken })
        .expect(200);

      const decoded = jwt.decode(refreshRes.body.accessToken) as any;
      expect(decoded.role).toBe('PROJECT_HEAD');
      expect(decoded.dealerId).toBe('dealer-2');

      // Now deactivate user -> refresh must be refused
      users.set(salesId, { ...users.get(salesId), isActive: false });
      await request(testApp)
        .post('/api/auth/refresh')
        .set('Authorization', `Bearer ${refreshRes.body.accessToken}`)
        .send({ refreshToken: refreshRes.body.refreshToken })
        .expect(401);
    });

    it('invalidates existing sessions when user is deactivated or password is reset', async () => {
      const adminToken = generateAccessToken({ id: adminId, role: 'ADMIN' as any, dealerId: null, zoneId: null, name: 'Admin', tokenVersion: 0 });

      const userLogin = await request(testApp)
        .post('/api/auth/login')
        .send({ email: 'sales@test.com', password: 'StrongPass1' })
        .expect(200);

      // Allowed before reset
      await request(testApp)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${userLogin.body.accessToken}`)
        .expect(200);

      // Admin resets password -> existing token must be rejected
      const resetRes = await request(testApp)
        .post(`/api/admin/users/${salesId}/reset-password`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(resetRes.body.temporaryPassword).toBeTruthy();

      await request(testApp)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${userLogin.body.accessToken}`)
        .expect(401);

      // Login with temporary password forces password change
      const tempLogin = await request(testApp)
        .post('/api/auth/login')
        .send({ email: 'sales@test.com', password: resetRes.body.temporaryPassword })
        .expect(200);

      expect(tempLogin.body.user.mustChangePassword).toBe(true);

      // Regular API call blocked until password is changed
      const blockedRes = await request(testApp)
        .get('/api/system-settings')
        .set('Authorization', `Bearer ${tempLogin.body.accessToken}`)
        .expect(403);
      expect(blockedRes.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

      // Wrong current password refused
      await request(testApp)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${tempLogin.body.accessToken}`)
        .send({ currentPassword: 'WrongPassword1', newPassword: 'NewStrongPassword1' })
        .expect(401);

      // Valid password change succeeds and unlocks API access with fresh tokens
      const changeRes = await request(testApp)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${tempLogin.body.accessToken}`)
        .send({ currentPassword: resetRes.body.temporaryPassword, newPassword: 'NewStrongPassword1' })
        .expect(200);

      expect(changeRes.body.user.mustChangePassword).toBe(false);

      await request(testApp)
        .get('/api/system-settings')
        .set('Authorization', `Bearer ${changeRes.body.accessToken}`)
        .expect(200);

      // Admin deactivates user -> session ends immediately
      await request(testApp)
        .delete(`/api/admin/users/${salesId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(200);

      await request(testApp)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${changeRes.body.accessToken}`)
        .expect(401);
    });

    it('never returns password hash from updateUser or updateTeamMember', async () => {
      const adminToken = generateAccessToken({ id: adminId, role: 'ADMIN' as any, dealerId: null, zoneId: null, name: 'Admin', tokenVersion: 0 });
      const dealerToken = generateAccessToken({ id: dealerAdminId, role: 'DEALER_ADMIN' as any, dealerId: 'dealer-1', zoneId: null, name: 'Dealer Admin', tokenVersion: 0 });

      const adminUpdate = await request(testApp)
        .put(`/api/admin/users/${salesId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Updated Sales' })
        .expect(200);
      expect(adminUpdate.body.data.password).toBeUndefined();

      const dealerUpdate = await request(testApp)
        .put(`/api/dealer/team/${dealerStaffId}`)
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({ name: 'Updated Dealer Staff' })
        .expect(200);
      expect(dealerUpdate.body.data.password).toBeUndefined();
    });
  });

  describe('downloadGeoTiff host & redirect restrictions', () => {
    it('allows exact https://solar.googleapis.com and rejects others', async () => {
      const token = generateAccessToken({ id: adminId, role: 'ADMIN' as any, dealerId: null, zoneId: null, name: 'Admin', tokenVersion: 0 });

      await request(testApp)
        .get('/api/google-maps/solar/geotiff')
        .query({ url: 'https://solar.googleapis.com/v1/geoTiff:get?id=abc' })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect((axios.get as jest.Mock)).toHaveBeenCalledWith(
        expect.stringContaining('https://solar.googleapis.com/v1/geoTiff:get?id=abc&key=fake-google-key'),
        expect.objectContaining({ maxRedirects: 0 })
      );

      for (const badUrl of [
        'http://solar.googleapis.com/v1/geoTiff:get?id=abc',
        'https://evil.com/steal',
        'https://solar.googleapis.com.evil.com/v1/geoTiff:get',
        'https://solar.googleapis.com:8443/v1/geoTiff:get',
        'https://user@solar.googleapis.com/v1/geoTiff:get',
      ]) {
        await request(testApp)
          .get('/api/google-maps/solar/geotiff')
          .query({ url: badUrl })
          .set('Authorization', `Bearer ${token}`)
          .expect(403);
      }
    });
  });

  describe('Async error handling in travel-log and system-setting controllers', () => {
    it('passes unexpected DB errors to Express errorHandler instead of crashing', async () => {
      const token = generateAccessToken({ id: adminId, role: 'ADMIN' as any, dealerId: null, zoneId: null, name: 'Admin', tokenVersion: 0 });
      mockPrisma.travelLog.findMany.mockRejectedValueOnce(new Error('DB boom'));
      const res1 = await request(testApp)
        .get('/api/travel-logs')
        .set('Authorization', `Bearer ${token}`)
        .expect(500);
      expect(res1.body.success).toBe(false);

      mockPrisma.systemSetting.findMany.mockRejectedValueOnce(new Error('Settings DB boom'));
      const res2 = await request(testApp)
        .get('/api/system-settings')
        .set('Authorization', `Bearer ${token}`)
        .expect(500);
      expect(res2.body.success).toBe(false);
    });
  });

  describe('CORS environment check', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevUrl = process.env.FRONTEND_URL;

    afterEach(() => {
      process.env.NODE_ENV = prevEnv;
      process.env.FRONTEND_URL = prevUrl;
    });

    it('rejects arbitrary localhost origins in production', () => {
      process.env.NODE_ENV = 'production';
      process.env.FRONTEND_URL = 'https://crm.example.com';
      expect(isAllowedOrigin('https://crm.example.com')).toBe(true);
      expect(isAllowedOrigin('http://localhost:5173')).toBe(false);
    });

    it('allows localhost origins in development', () => {
      process.env.NODE_ENV = 'development';
      expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    });
  });

  describe('Rate limiter keying by user and login email+IP', () => {
    it('isolates failed login limits by email+IP and API limits by user', async () => {
      // 5 failed logins for userA@test.com locks userA, not admin@test.com from same IP
      for (let i = 0; i < 5; i++) {
        await request(testApp)
          .post('/api/auth/login')
          .send({ email: 'userA@test.com', password: 'wrong' })
          .expect(401);
      }
      await request(testApp)
        .post('/api/auth/login')
        .send({ email: 'userA@test.com', password: 'wrong' })
        .expect(429);

      // Different email from same IP still allowed to login
      await request(testApp)
        .post('/api/auth/login')
        .send({ email: 'admin@test.com', password: 'StrongPass1' })
        .expect(200);
    });
  });

  describe('Webhook raw-body signature verification', () => {
    it('verifies WhatsApp and SendGrid signatures against exact raw body', async () => {
      const rawJson = '{ "b": 2, "a": 1 }'; // key order & spacing would differ from JSON.stringify
      const waSig = 'sha256=' + crypto.createHmac('sha256', 'wa-secret').update(rawJson).digest('hex');

      await request(testApp)
        .post('/api/webhooks/whatsapp')
        .set('Content-Type', 'application/json')
        .set('x-hub-signature-256', waSig)
        .send(rawJson)
        .expect(200);

      await request(testApp)
        .post('/api/webhooks/whatsapp')
        .set('Content-Type', 'application/json')
        .set('x-hub-signature-256', 'sha256=bad')
        .send(rawJson)
        .expect(401);

      const ts = '1700000000';
      const sgPayload = '[{ "event": "open", "email": "x@y.com" }]';
      const sgSig = crypto.createHmac('sha256', 'sg-secret').update(ts + sgPayload).digest('base64');

      await request(testApp)
        .post('/api/webhooks/sendgrid')
        .set('Content-Type', 'application/json')
        .set('x-twilio-email-event-webhook-timestamp', ts)
        .set('x-twilio-email-event-webhook-signature', sgSig)
        .send(sgPayload)
        .expect(200);

      await request(testApp)
        .post('/api/webhooks/sendgrid')
        .set('Content-Type', 'application/json')
        .set('x-twilio-email-event-webhook-timestamp', ts)
        .set('x-twilio-email-event-webhook-signature', 'invalid')
        .send(sgPayload)
        .expect(401);
    });
  });

  describe('Socket.io authentication and scoped rooms', () => {
    it('requires access token, joins only own room, and scopes entity_updated', async () => {
      const srv = createServer(testApp);
      const socketServer = initSocket(srv);
      await new Promise<void>((resolve) => srv.listen(0, resolve));
      const port = (srv.address() as any).port;
      const url = `http://localhost:${port}`;

      // Refused without token
      await new Promise<void>((resolve, reject) => {
        const badClient = ioClient(url, { transports: ['websocket'], reconnection: false });
        badClient.on('connect', () => {
          badClient.disconnect();
          reject(new Error('Should not connect without token'));
        });
        badClient.on('connect_error', () => {
          badClient.disconnect();
          resolve();
        });
      });

      const salesToken = generateAccessToken({ id: salesId, role: 'SALESPERSON' as any, dealerId: 'dealer-1', zoneId: 'zone-1', name: 'Sales', tokenVersion: 0 });
      const otherSalesId = 'sales-2';
      users.set(otherSalesId, { ...users.get(salesId), id: otherSalesId, email: 'sales2@test.com', dealerId: 'dealer-2' });
      const otherToken = generateAccessToken({ id: otherSalesId, role: 'SALESPERSON' as any, dealerId: 'dealer-2', zoneId: 'zone-1', name: 'Sales 2', tokenVersion: 0 });

      const client1: ClientSocket = ioClient(url, { transports: ['websocket'], auth: { token: salesToken }, reconnection: false });
      const client2: ClientSocket = ioClient(url, { transports: ['websocket'], auth: { token: otherToken }, reconnection: false });

      await Promise.all([
        new Promise<void>((res, rej) => {
          client1.on('connect', res);
          client1.on('connect_error', (e) => rej(new Error(`client1 connect_error: ${e.message}`)));
        }),
        new Promise<void>((res, rej) => {
          client2.on('connect', res);
          client2.on('connect_error', (e) => rej(new Error(`client2 connect_error: ${e.message}`)));
        }),
      ]);

      // client2 attempts to join client1's room (must be ignored)
      client2.emit('join_user_room', salesId);

      const c1Events: any[] = [];
      const c2Events: any[] = [];
      client1.on('entity_updated', (d) => c1Events.push(d));
      client2.on('entity_updated', (d) => c2Events.push(d));

      await new Promise((r) => setTimeout(r, 80));
      broadcastEntityUpdate('CUSTOMER', 'cust-123', { dealerId: 'dealer-1', assignedSalesperson: salesId });
      await new Promise((r) => setTimeout(r, 120));

      expect(c1Events).toEqual([{ entityType: 'CUSTOMER', entityId: 'cust-123' }]);
      expect(c2Events).toEqual([]);

      client1.disconnect();
      client2.disconnect();
      socketServer.disconnectSockets(true);
      await new Promise<void>((resolve) => {
        socketServer.close();
        srv.close(() => resolve());
        setTimeout(resolve, 150);
      });
    }, 10000);
  });
});

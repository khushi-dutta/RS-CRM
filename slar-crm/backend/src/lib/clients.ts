import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { Queue } from 'bullmq';

export const prisma = new PrismaClient();

// Add global middleware to sync changes up to frontend instantaneously
prisma.$use(async (params, next) => {
  const result = await next(params);

  // Notifications saved in bulk, or without the notification service, still reach the people at once
  if (params.model === 'Notification' && (params.action === 'create' || params.action === 'createMany')) {
    try {
      const rows = ([] as any[]).concat(params.args?.data ?? []);
      const { emitNotificationsChanged } = require('./socket');
      emitNotificationsChanged(
        rows.map((r: any) => ({ userId: r.userId, title: r.title, message: r.message })),
        // A single one from the notification service is already shown with its own event
        params.action === 'createMany',
      );
    } catch {
      // A missing socket never stops the save
    }
  }

  if (['create', 'update', 'upsert', 'delete'].includes(params.action)) {
    if (params.model === 'Customer' || params.model === 'Lead') {
      try {
        const { broadcastEntityUpdate } = require('./socket');
        const entityId = result?.id;
        if (entityId) {
          // Fire-and-forget sync scoped to authorized users only
          broadcastEntityUpdate(params.model.toUpperCase(), entityId, {
            dealerId: result?.dealerId ?? null,
            assignedSalesperson: result?.assignedSalesperson ?? null,
            assignedCallingStaff: result?.assignedCallingStaff ?? null,
            assignedDocumentation: result?.assignedDocumentation ?? null,
            assignedInstallation: result?.assignedInstallation ?? null,
            assignedAccountant: result?.assignedAccountant ?? null,
          });
        }
      } catch (e) {
        // Do not crash the app tracking socket broadcast 
      }
    }
  }

  return result;
});

type QueueLike = {
  add: (name: string, data: unknown, opts?: any) => Promise<any>;
};

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const redisEnabled = process.env.DISABLE_REDIS !== 'true';

export let redis: Redis | null = null;
/** For BullMQ, whose commands have to wait for Redis. Everything else uses `redis`, which gives up quickly. */
export let queueConnection: Redis | null = null;
export let redisAvailable = false;

if (redisEnabled) {
  const options = {
    lazyConnect: true,
    enableReadyCheck: true,
    retryStrategy: (times: number) => Math.min(times * 1000, 30000),
  };
  queueConnection = new Redis(REDIS_URL, { ...options, maxRetriesPerRequest: null });
  queueConnection.on('error', () => {});

  // Without Redis a command fails at once, so that nobody's request waits for it; callers then use the database
  const client = new Redis(REDIS_URL, {
    ...options,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    commandTimeout: 2000,
  });

  client.on('ready', () => {
    redisAvailable = true;
  });

  client.on('close', () => {
    redisAvailable = false;
  });

  client.on('end', () => {
    redisAvailable = false;
  });

  client.on('error', () => {
    redisAvailable = false;
  });

  client.connect().catch(() => {
    redisAvailable = false;
  });

  redis = client;
}

const noopQueue: QueueLike = {
  async add(_name: string, _data: unknown, _opts?: any) {
    return null;
  },
};

export const emailQueue: QueueLike = queueConnection ? new Queue('email-campaigns', { connection: queueConnection }) : noopQueue;
export const whatsappQueue: QueueLike = queueConnection ? new Queue('whatsapp-campaigns', { connection: queueConnection }) : noopQueue;

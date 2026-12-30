'use strict';

const { createRequire } = require('node:module');
const appRequire = createRequire('/app/backend/package.json');
const { PrismaClient } = appRequire('@prisma/client');
const Redis = appRequire('ioredis');

async function check() {
  if (!process.env.DATABASE_URL || !process.env.REDIS_URL || process.env.DISABLE_REDIS === 'true') {
    throw new Error('Required dependency configuration missing');
  }
  const database = new PrismaClient({ log: [], errorFormat: 'minimal' });
  const redis = new Redis(process.env.REDIS_URL, {
    lazyConnect: true,
    connectTimeout: 2500,
    commandTimeout: 2500,
    retryStrategy: () => null,
  });
  // ioredis can emit error objects containing connection details.
  redis.on('error', () => {});
  try {
    const [health, [schema], cache] = await Promise.all([
      fetch('http://127.0.0.1:4000/health', { signal: AbortSignal.timeout(2500), redirect: 'error' }),
      database.$queryRaw`SELECT count(*)::int AS applied FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
      redis.connect().then(() => redis.ping()),
    ]);
    if (!health.ok || schema.applied !== 14 || cache !== 'PONG') throw new Error('Dependency not ready');
  } finally {
    redis.disconnect();
    await database.$disconnect();
  }
}

const limit = setTimeout(() => {
  console.error('Staging readiness timed out');
  process.exit(1);
}, 7000);
check().catch(() => {
  console.error('API, PostgreSQL, migrations or Redis not ready');
  process.exitCode = 1;
}).finally(() => clearTimeout(limit));

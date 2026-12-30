import { Queue } from 'bullmq';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { prisma } from '../../lib/clients';
import { automationHealth, dispatch, perform, startAutomation } from '../services/automation';
import { jobId, queueName, ScheduleJob, ScheduleQueue, scheduleWorker } from '../services/schedule-queue';
import { scheduleFixture } from './schedule-fixture';

// Real queue and real database. The address is given only for a disposable Redis on this computer.
const redisUrl = process.env.TEST_REDIS_URL ?? '';
const db = process.env.TEST_DATABASE_URL && /^redis:\/\/[^/]*@?127\.0\.0\.1:\d+$/.test(redisUrl) ? describe : describe.skip;
jest.setTimeout(40000);
const s = scheduleFixture();
const until = async (check: () => Promise<boolean> | boolean, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error('Not reached in time');
};

db('Schedule queue on a real Redis', () => {
  // Every run has its own names, inside the part of Redis that the test user can reach.
  const namespace = process.env.TEST_MARKETING_QUEUE_PREFIX || 'rscrm-p10';
  const prefix = namespace + ':t' + randomUUID().slice(0, 8);
  const options = { redisUrl, prefix };
  const close: (() => Promise<unknown>)[] = [];
  const open = () => { const queue = new ScheduleQueue(options); close.push(() => queue.close()); return queue; };
  const job = (attempt = 0): ScheduleJob => ({ scheduleId: randomUUID(), generation: 1, attempt });
  beforeAll(async () => { await s.start(); s.on({ MARKETING_REDIS_URL: redisUrl, MARKETING_QUEUE_PREFIX: prefix.replace(':', '-') }); }, 30000);
  afterAll(async () => {
    await Promise.all(close.map(c => c()));
    const client = new Redis(redisUrl);
    const keys: string[] = [];
    for await (const part of client.scanStream({ match: prefix + ':*', count: 500 })) keys.push(...part as string[]);
    if (keys.length) await client.del(...keys);
    await client.quit();
    await s.stop();
  }, 30000);

  test('delivers a job once, also when it is added several times', async () => {
    const queue = open();
    await until(() => queue.ready());
    const one = job();
    await Promise.all([1, 2, 3, 4, 5].map(() => queue.add(one)));
    const seen: ScheduleJob[] = [];
    const worker = scheduleWorker(options, async j => { seen.push(j); });
    await until(() => seen.length > 0);
    await new Promise(r => setTimeout(r, 500));
    expect(seen).toEqual([one]);
    expect(jobId(one)).toBe(one.scheduleId + '.1.0');
    await worker.close();
  });
  test('several workers share the jobs without doing one twice, and more than one runs at a time', async () => {
    const queue = open();
    const jobs = Array.from({ length: 20 }, () => job());
    const seen: string[] = [];
    let now = 0, most = 0;
    const work = async (j: ScheduleJob) => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 40)); now--; seen.push(j.scheduleId); };
    const workers = [scheduleWorker(options, work), scheduleWorker(options, work), scheduleWorker(options, work)];
    await Promise.all(jobs.map(j => queue.add(j)));
    await until(() => seen.length >= 20);
    expect([...seen].sort()).toEqual(jobs.map(j => j.scheduleId).sort());
    expect(most).toBeGreaterThan(1);
    await Promise.all(workers.map(w => w.close()));
  });
  test('repeats a failed job with a growing delay', async () => {
    const queue = open();
    const times: number[] = [];
    const worker = scheduleWorker(options, async () => { times.push(Date.now()); if (times.length < 3) throw new Error('Synthetic failure'); });
    await queue.add(job());
    await until(() => times.length === 3);
    expect(times[2] - times[1]).toBeGreaterThan((times[1] - times[0]) * 1.3);
    await worker.close();
  });
  test('BullMQ keeps a delayed job until its time', async () => {
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
    const plain = new Queue(queueName, { connection, prefix });
    let ran = 0;
    const worker = scheduleWorker(options, async () => { ran = Date.now(); });
    const added = Date.now();
    await plain.add('run', job(), { delay: 1200 });
    await until(() => ran > 0);
    expect(ran - added).toBeGreaterThanOrEqual(1150);
    await worker.close(); await plain.close(); await connection.quit();
  });
  test('runs a due campaign from the database through the queue to the mock provider, exactly one execution', async () => {
    const row = await s.email(['a', 'b']);
    const plan = await s.schedule(row);
    await s.due(plan.id);
    const queues = [open(), open()];
    await until(async () => (await Promise.all(queues.map(q => q.ready()))).every(Boolean));
    const workers = [scheduleWorker(options, j => perform(j)), scheduleWorker(options, j => perform(j))];
    await Promise.all([...queues, ...queues].map(q => dispatch(q)));
    await until(async () => (await s.stored(plan.id)).status === 'COMPLETED');
    expect(await s.read(plan.id)).toMatchObject({ attemptCount: 1, attempts: [{ passed: 2 }] });
    expect(await prisma.marketingDelivery.count({ where: { campaignId: row.id, mode: 'LIVE' } })).toBe(0);
    await Promise.all(workers.map(w => w.close()));
  });
  test('a job lost by the queue is added again from the database', async () => {
    const row = await s.email(['a']);
    const plan = await s.schedule(row);
    await s.due(plan.id);
    const queue = open();
    await until(() => queue.ready());
    await dispatch(queue);
    const client = new Redis(redisUrl);
    const keys: string[] = [];
    for await (const part of client.scanStream({ match: prefix + ':*', count: 500 })) keys.push(...part as string[]);
    expect(keys.some(k => k.includes(plan.id))).toBe(true);
    await client.del(...keys);
    await client.quit();
    const worker = scheduleWorker(options, j => perform(j));
    await dispatch(queue);
    await until(async () => (await s.stored(plan.id)).status === 'COMPLETED');
    expect((await s.stored(plan.id)).attemptCount).toBe(1);
    await worker.close();
  });
  test('an unreachable queue is reported quickly and changes nothing', async () => {
    const away = new ScheduleQueue({ redisUrl: 'redis://127.0.0.1:1', prefix });
    const row = await s.email(['a']);
    const plan = await s.schedule(row);
    await s.due(plan.id);
    const started = Date.now();
    expect(await away.ready()).toBe(false);
    await dispatch(away);
    expect(Date.now() - started).toBeLessThan(10000);
    expect(await s.stored(plan.id)).toMatchObject({ status: 'PENDING', attemptCount: 0 });
    const worker = scheduleWorker({ redisUrl: 'redis://127.0.0.1:1', prefix }, async () => {});
    const closing = Date.now();
    await Promise.all([away.close(), worker.close()]);
    expect(Date.now() - closing).toBeLessThan(5000);
  });
  test('the process starts, reports itself, executes and stops cleanly', async () => {
    s.on({ MARKETING_REDIS_URL: redisUrl, MARKETING_QUEUE_PREFIX: namespace });
    const row = await s.email(['a']);
    const plan = await s.schedule(row);
    await s.due(plan.id);
    const started = startAutomation(200);
    expect(started).not.toBeNull();
    expect(startAutomation(200)).toBeNull();
    await until(async () => (await s.stored(plan.id)).status === 'COMPLETED');
    await until(async () => (await automationHealth()).scheduler === 'RUNNING');
    expect(await automationHealth()).toMatchObject({ enabled: true, queueConfigured: true, queue: 'AVAILABLE' });
    await started!.stop();
    expect(await automationHealth()).toMatchObject({ queue: 'UNAVAILABLE' });
  });
});

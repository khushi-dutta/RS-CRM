import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';

export const queueName = 'marketing-schedules';
// A job only points to a row in PostgreSQL. It carries no text, address, account or credential.
export type ScheduleJob = { scheduleId: string; generation: number; attempt: number };
export const jobId = (job: ScheduleJob) => [job.scheduleId, job.generation, job.attempt].join('.');
type Settings = { redisUrl: string; prefix: string };

const reconnect = (times: number) => Math.min(times * 500, 10000);
const heartbeatLife = 60;
// BullMQ waits for a connection before it closes. Without Redis that would keep the process from ending.
const within = (work: Promise<unknown>, ms = 5000) => {
  let timer: NodeJS.Timeout;
  return Promise.race([work.catch(() => {}), new Promise(resolve => { timer = setTimeout(resolve, ms); })]).finally(() => clearTimeout(timer));
};

export class ScheduleQueue {
  private readonly client: Redis;
  private readonly queue: Queue<ScheduleJob>;
  private readonly heartbeatKey: string;
  constructor({ redisUrl, prefix }: Settings) {
    // A command fails at once while Redis is away, so nothing waits for it. PostgreSQL keeps the schedule.
    this.client = new Redis(redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false, commandTimeout: 3000, retryStrategy: reconnect });
    this.client.on('error', () => {});
    this.queue = new Queue(queueName, { connection: this.client, prefix, defaultJobOptions: {
      // The processor can fail only before a provider is asked, so repeating the job is safe.
      attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: true, removeOnFail: true } });
    this.queue.on('error', () => {});
    this.heartbeatKey = prefix + ':' + queueName + ':heartbeat';
  }
  async ready() {
    if (this.client.status !== 'ready') return false;
    // PING can succeed when Redis denies access to this queue's namespace.
    return this.client.exists(this.heartbeatKey).then(() => true, () => false);
  }
  // The same job number is accepted once, so repeating this after a crash adds nothing.
  async add(job: ScheduleJob) { await this.queue.add('run', job, { jobId: jobId(job) }); }
  async beat() { await this.client.set(this.heartbeatKey, new Date().toISOString(), 'EX', heartbeatLife); }
  async lastBeat() { return this.client.get(this.heartbeatKey).catch(() => null); }
  async close() {
    if (this.client.status === 'ready') await within(this.queue.close());
    this.client.disconnect();
  }
}

export function scheduleWorker({ redisUrl, prefix }: Settings, work: (job: ScheduleJob) => Promise<void>, options: { concurrency?: number; lockDuration?: number; stalledInterval?: number } = {}) {
  let closing = false;
  // The blocking connection is a BullMQ duplicate and inherits this retry strategy.
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null, retryStrategy: times => closing ? null : reconnect(times) });
  connection.on('error', () => {});
  const worker = new Worker<ScheduleJob>(queueName, job => work(job.data), { connection, prefix, concurrency: 2, ...options, autorun: false });
  worker.on('error', () => {});
  // BullMQ 4 starts its lock timers before the blocking connection is ready.
  void worker.waitUntilReady().then(() => { if (!closing) return worker.run(); }).catch(() => {});
  return { worker, close: async (force = false) => {
    // A running execution may finish. What is cut off here is recovered from the database.
    closing = true;
    const online = connection.status === 'ready';
    await within(worker.close(force || !online), online ? 30000 : 2000);
    connection.disconnect();
  } };
}

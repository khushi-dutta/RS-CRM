import { marketingFlags } from './feature-flags';

// The queue has its own address and key prefix. The addresses of the existing campaign queues are never used here.
export function schedulerConfig(env: NodeJS.ProcessEnv = process.env) {
  const prefix = env.MARKETING_QUEUE_PREFIX ?? '';
  return {
    enabled: marketingFlags(env).enabled && env.MARKETING_SCHEDULER_ENABLED === 'true',
    redisUrl: /^rediss?:\/\/\S+$/.test(env.MARKETING_REDIS_URL ?? '') ? env.MARKETING_REDIS_URL! : null,
    prefix: /^(?=.{3,40}$)[A-Za-z0-9_-]{3,}(?::[A-Za-z0-9_-]{3,})?$/.test(prefix) ? prefix : 'rscrm-marketing',
  };
}

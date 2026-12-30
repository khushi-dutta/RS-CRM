import { z } from 'zod';
import { marketingFlags } from './feature-flags';
import { socialBlockers } from './social';
import { scopeKey, timestamp, uuid } from '../validation/common';

const target = z.object({
  platform: z.enum(['FACEBOOK', 'INSTAGRAM']),
  id: z.string().regex(/^\d{3,40}$/),
  format: z.enum(['TEXT', 'IMAGE']),
}).strict().refine(value => value.platform === 'FACEBOOK' || value.format === 'IMAGE');
const pilot = z.object({
  scopeId: scopeKey,
  publishers: z.array(uuid).min(1).max(10),
  accountManagers: z.array(uuid).min(1).max(10),
  destinations: z.array(target).min(1).max(10),
  startsAt: timestamp,
  endsAt: timestamp,
  maxPublications: z.number().int().min(1).max(5),
}).strict().refine(value => {
  const duration = Date.parse(value.endsAt) - Date.parse(value.startsAt);
  return duration > 0 && duration <= 24 * 3600000;
});

export function metaPilot(env: NodeJS.ProcessEnv = process.env) {
  const flags = marketingFlags(env);
  if (!flags.enabled || !flags.requested.social || env.MARKETING_META_LIVE_ENABLED !== 'true' || flags.dryRun)
    return { state: 'DISABLED', pilot: null } as const;

  const raw = env.MARKETING_META_PILOT ?? '';
  if (socialBlockers(env).length || !raw || raw.length > 8192) return { state: 'NOT_CONFIGURED', pilot: null } as const;
  try {
    const result = pilot.safeParse(JSON.parse(raw));
    if (result.success) {
      const now = Date.now();
      return now >= Date.parse(result.data.startsAt) && now < Date.parse(result.data.endsAt)
        ? { state: 'READY', pilot: result.data } as const
        : { state: 'WINDOW_CLOSED', pilot: null } as const;
    }
  } catch { /* Invalid configuration fails closed without echoing configuration. */ }
  return { state: 'NOT_CONFIGURED', pilot: null } as const;
}

export type MetaPilot = NonNullable<ReturnType<typeof metaPilot>['pilot']>;
export function allowedDestination(config: MetaPilot, platform: string, id: string, format?: 'TEXT' | 'IMAGE') {
  return config.destinations.some(value => value.platform === platform && value.id === id && (!format || value.format === format));
}

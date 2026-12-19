import { createHash } from 'crypto';
import { prisma, redis } from '../lib/clients';

export interface UserSecurityState {
  tokenVersion: number;
  mustChangePassword: boolean;
  isDeactivated: boolean;
}

const DEFAULT_STATE: UserSecurityState = {
  tokenVersion: 0,
  mustChangePassword: false,
  isDeactivated: false,
};

const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const SECURITY_CACHE_TTL_SECONDS = 3600;

const fallbackRefreshTokens = new Map<string, Map<string, number>>();
const fallbackSecurityState = new Map<string, UserSecurityState>();
// Users whose latest value could not be written to Redis: what Redis still holds for them is out of date
const unsyncedRefreshTokens = new Set<string>();
const unsyncedSecurityState = new Set<string>();

function settingKey(userId: string) {
  return `USER_SEC_${userId}`;
}

function redisSecurityKey(userId: string) {
  return `user_sec:${userId}`;
}

function parseState(raw: string | null | undefined): UserSecurityState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return {
      tokenVersion: typeof parsed.tokenVersion === 'number' ? parsed.tokenVersion : 0,
      mustChangePassword: Boolean(parsed.mustChangePassword),
      isDeactivated: Boolean(parsed.isDeactivated),
    };
  } catch {
    return null;
  }
}

export async function getUserSecurityState(userId: string): Promise<UserSecurityState> {
  if (redis && !unsyncedSecurityState.has(userId)) {
    try {
      const cached = parseState(await redis.get(redisSecurityKey(userId)));
      if (cached) {
        fallbackSecurityState.set(userId, cached);
        return cached;
      }
    } catch {
      // fall through to DB / local cache
    }
  }

  try {
    const setting = await prisma.systemSetting.findUnique({ where: { key: settingKey(userId) } });
    const parsed = parseState(setting?.value);
    if (parsed) {
      fallbackSecurityState.set(userId, parsed);
      if (redis) {
        redis
          .set(redisSecurityKey(userId), JSON.stringify(parsed), 'EX', SECURITY_CACHE_TTL_SECONDS)
          .then(() => unsyncedSecurityState.delete(userId))
          .catch(() => {});
      }
      return parsed;
    }
    fallbackSecurityState.delete(userId);
    return { ...DEFAULT_STATE };
  } catch {
    const mem = fallbackSecurityState.get(userId);
    if (mem) return mem;
  }

  return { ...DEFAULT_STATE };
}

async function saveUserSecurityState(userId: string, state: UserSecurityState): Promise<UserSecurityState> {
  fallbackSecurityState.set(userId, state);
  const serialized = JSON.stringify(state);

  if (redis) {
    try {
      await redis.set(redisSecurityKey(userId), serialized, 'EX', SECURITY_CACHE_TTL_SECONDS);
      unsyncedSecurityState.delete(userId);
    } catch {
      // non-fatal, DB is source of truth
      unsyncedSecurityState.add(userId);
    }
  }

  await prisma.systemSetting.upsert({
    where: { key: settingKey(userId) },
    update: { value: serialized },
    create: { key: settingKey(userId), value: serialized },
  });

  return state;
}

// Each signed-in device has its own refresh token, so signing in on a phone does not sign the laptop out.
// They are kept as sha256 hashes with their expiry time, in one Redis hash per user.
const MAX_SESSIONS = 10;
/** After a token is swapped for a new one, the old one still works this long, for a second tab that refreshed at the same moment. */
const ROTATION_GRACE_MS = 30 * 1000;

type Sessions = Map<string, number>;

function sessionsKey(userId: string) {
  return `refresh_sessions:${userId}`;
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

async function readSessions(userId: string): Promise<Sessions> {
  if (redis && !unsyncedRefreshTokens.has(userId)) {
    try {
      const raw = await redis.hgetall(sessionsKey(userId));
      return new Map(Object.entries(raw).map(([k, v]) => [k, Number(v)]));
    } catch {
      // fall back to in-memory map
    }
  }
  return new Map(fallbackRefreshTokens.get(userId) ?? []);
}

async function writeSessions(userId: string, sessions: Sessions): Promise<void> {
  const now = Date.now();
  for (const [hash, expiresAt] of sessions) if (!(expiresAt > now)) sessions.delete(hash);
  // Too many devices: the one that was used least recently is signed out
  const kept = new Map([...sessions].sort((a, b) => b[1] - a[1]).slice(0, MAX_SESSIONS));
  fallbackRefreshTokens.set(userId, kept);
  if (!redis) return;
  try {
    const key = sessionsKey(userId);
    const multi = redis.multi().del(key);
    if (kept.size) {
      multi.hset(key, Object.fromEntries([...kept].map(([k, v]) => [k, String(v)])));
      multi.pexpireat(key, Math.max(...kept.values()));
    }
    await multi.exec();
    unsyncedRefreshTokens.delete(userId);
  } catch {
    unsyncedRefreshTokens.add(userId);
  }
}

/** Starts a session on one more device. */
export async function addRefreshSession(userId: string, refreshToken: string): Promise<void> {
  const sessions = await readSessions(userId);
  sessions.set(hashToken(refreshToken), Date.now() + REFRESH_TTL_SECONDS * 1000);
  await writeSessions(userId, sessions);
}

export async function hasRefreshSession(userId: string, refreshToken: string): Promise<boolean> {
  const expiresAt = (await readSessions(userId)).get(hashToken(refreshToken));
  return !!expiresAt && expiresAt > Date.now();
}

/** Swaps a device's token for a new one. */
export async function rotateRefreshSession(userId: string, oldToken: string, newToken: string): Promise<void> {
  const sessions = await readSessions(userId);
  const oldHash = hashToken(oldToken);
  const graceUntil = Date.now() + ROTATION_GRACE_MS;
  if (sessions.has(oldHash)) sessions.set(oldHash, Math.min(sessions.get(oldHash)!, graceUntil));
  sessions.set(hashToken(newToken), Date.now() + REFRESH_TTL_SECONDS * 1000);
  await writeSessions(userId, sessions);
}

/** Signs one device out. */
export async function removeRefreshSession(userId: string, refreshToken: string): Promise<void> {
  const sessions = await readSessions(userId);
  if (!sessions.delete(hashToken(refreshToken))) return;
  await writeSessions(userId, sessions);
}

/** Signs every device out. */
export async function deleteRefreshToken(userId: string): Promise<void> {
  await writeSessions(userId, new Map());
}

export async function setMustChangePassword(userId: string, mustChangePassword: boolean): Promise<UserSecurityState> {
  const current = await getUserSecurityState(userId);
  return saveUserSecurityState(userId, {
    ...current,
    mustChangePassword,
  });
}

export async function invalidateUserSessions(
  userId: string,
  patch?: Partial<Pick<UserSecurityState, 'mustChangePassword' | 'isDeactivated'>>
): Promise<UserSecurityState> {
  const current = await getUserSecurityState(userId);
  await deleteRefreshToken(userId);
  return saveUserSecurityState(userId, {
    tokenVersion: current.tokenVersion + 1,
    mustChangePassword: patch?.mustChangePassword ?? current.mustChangePassword,
    isDeactivated: patch?.isDeactivated ?? current.isDeactivated,
  });
}

export async function clearDeactivated(userId: string): Promise<UserSecurityState> {
  const current = await getUserSecurityState(userId);
  return saveUserSecurityState(userId, {
    ...current,
    isDeactivated: false,
  });
}

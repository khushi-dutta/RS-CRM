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

const fallbackRefreshTokens = new Map<string, string>();
const fallbackSecurityState = new Map<string, UserSecurityState>();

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
  if (redis) {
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
        redis.set(redisSecurityKey(userId), JSON.stringify(parsed), 'EX', SECURITY_CACHE_TTL_SECONDS).catch(() => {});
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
    } catch {
      // non-fatal, DB is source of truth
    }
  }

  await prisma.systemSetting.upsert({
    where: { key: settingKey(userId) },
    update: { value: serialized },
    create: { key: settingKey(userId), value: serialized },
  });

  return state;
}

export async function setRefreshToken(userId: string, refreshToken: string): Promise<void> {
  fallbackRefreshTokens.set(userId, refreshToken);
  if (redis) {
    try {
      await redis.set(`refresh_token:${userId}`, refreshToken, 'EX', REFRESH_TTL_SECONDS);
      return;
    } catch {
      // fall back to in-memory map
    }
  }
}

export async function getRefreshToken(userId: string): Promise<string | null> {
  if (redis) {
    try {
      return await redis.get(`refresh_token:${userId}`);
    } catch {
      // fall back to in-memory map
    }
  }
  return fallbackRefreshTokens.get(userId) ?? null;
}

export async function deleteRefreshToken(userId: string): Promise<void> {
  fallbackRefreshTokens.delete(userId);
  if (redis) {
    try {
      await redis.del(`refresh_token:${userId}`);
    } catch {
      // ignore redis errors
    }
  }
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

import { marketingFlags } from './feature-flags';

// Verified against the official changelog on 2026-12-23. Graph API versions expire, so this is reviewed before live use.
export const graphVersion = 'v27.0';
export const callbackPath = '/marketing/social-posts/callback';

// "name:base64 of 32 bytes" pairs. The first key encrypts, and every listed key can still decrypt.
// One wrong entry makes the whole setting unusable, so a typing mistake never silently drops a key.
export function encryptionKeys(env: NodeJS.ProcessEnv = process.env) {
  const keys = new Map<string, Buffer>();
  for (const pair of (env.MARKETING_SOCIAL_ENCRYPTION_KEYS ?? '').split(',')) {
    const [, id, value] = /^\s*([A-Za-z0-9_-]{1,32}):([A-Za-z0-9+/]{43}=)\s*$/.exec(pair) ?? [];
    if (!id || keys.has(id)) return null;
    keys.set(id, Buffer.from(value, 'base64'));
  }
  return keys;
}

const exactUrl = (value?: string) => {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'https:' && url.href === value && !url.username && !url.search && !url.hash && url.pathname === callbackPath ? value : null;
  } catch { return null; }
};

// Server configuration only. An invalid value counts as missing.
export function socialConfig(env: NodeJS.ProcessEnv = process.env) {
  const { MARKETING_META_APP_ID: id = '', MARKETING_META_APP_SECRET: secret = '', MARKETING_META_WEBHOOK_VERIFY_TOKEN: verify = '' } = env;
  return {
    appId: /^\d{5,30}$/.test(id) ? id : null,
    appSecret: /^[A-Za-z0-9]{32,128}$/.test(secret) ? secret : null,
    // Meta compares the address exactly, so the configured text is used unchanged.
    redirectUri: exactUrl(env.MARKETING_META_REDIRECT_URI),
    verifyToken: /^[\w-]{32,200}$/.test(verify) ? verify : null,
    keys: encryptionKeys(env),
  };
}

// Every reason that a real connection or publication is impossible. An empty list is necessary but not sufficient:
// connecting also needs MARKETING_MANAGE_ACCOUNTS and publishing MARKETING_PUBLISH, which no role holds.
export function socialBlockers(env: NodeJS.ProcessEnv = process.env) {
  const flags = marketingFlags(env);
  const c = socialConfig(env);
  return ([
    ['MARKETING_DISABLED', flags.enabled], ['SOCIAL_DISABLED', flags.requested.social], ['DRY_RUN', !flags.dryRun],
    ['APP', c.appId && c.appSecret], ['REDIRECT', c.redirectUri], ['ENCRYPTION', c.keys], ['WEBHOOK', c.verifyToken],
  ] as const).filter(([, ok]) => !ok).map(([code]) => code);
}

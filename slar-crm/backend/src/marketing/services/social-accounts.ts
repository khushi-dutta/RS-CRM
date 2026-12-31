import { createHash, randomBytes, randomUUID } from 'crypto';
import { MarketingSocialAccount, Prisma } from '@prisma/client';
import { z } from 'zod';
import { callbackPath, graphVersion, socialBlockers, socialConfig } from '../config/social';
import { marketingFlags } from '../config/feature-flags';
import { allowedDestination, metaPilot, type MetaPilot } from '../config/meta-pilot';
import { failure } from '../utils/errors';
import { boundedArray, text, uuid, validateFields } from '../validation/common';
import { Context } from './access';
import { recordSocial } from './audit';
import { nextTime } from './discounts';
import type { Run } from './emails';
import { serializable } from './serializable';
import { Grant, GraphFailure, MetaProvider, MockSocialProvider, required, SocialProvider } from './social-provider';
import { seal, unseal } from './social-vault';

const lifetime = 10 * 60000;
export const refPrefix = 'vault://marketing-social/';
const hash = (state: string) => createHash('sha256').update(state).digest('hex');
type Stored = MarketingSocialAccount & { credentialRecord: { id: string } | null };
export const withCredential = { credentialRecord: { select: { id: true } } } as const;

// Connected is claimed only while an encrypted credential from a completed sign-in exists. Any other row is not usable.
export function accountState(row: Stored) {
  if (row.status !== 'CONNECTED') return row.status;
  if (row.tokenExpiresAt && row.tokenExpiresAt <= new Date()) return 'EXPIRED' as const;
  if (!row.credentialRecord || row.credentialRef !== refPrefix + row.credentialRecord.id) return 'UNVERIFIED' as const;
  return row.isSynthetic ? 'MOCK_CONNECTED' as const : 'CONNECTED' as const;
}
export const lacking = (row: MarketingSocialAccount) => required[row.platform as 'FACEBOOK' | 'INSTAGRAM'].filter(name => !row.permissions.includes(name));
export const presentAccount = (row: Stored) => ({ id: row.id, scopeId: row.scopeId, platform: row.platform, providerAccountId: row.providerAccountId,
  displayName: row.displayName, accountType: row.accountType, state: accountState(row), synthetic: row.isSynthetic, permissions: row.permissions,
  missingPermissions: lacking(row), tokenExpiresAt: row.tokenExpiresAt, connectedAt: row.connectedAt, disconnectedAt: row.disconnectedAt,
  disconnectReason: row.disconnectReason, updatedAt: row.updatedAt });

export async function listAccounts(ctx: Context) {
  const rows = await ctx.tx.marketingSocialAccount.findMany({ where: { scopeId: ctx.scopeId }, include: withCredential,
    orderBy: [{ platform: 'asc' }, { displayName: 'asc' }, { id: 'asc' }], take: 200 });
  return { items: rows.map(presentAccount) };
}
// Presence only. No value is returned, and nothing here proves that an app was reviewed.
export function socialStatus(ctx: Context) {
  const c = socialConfig();
  const flags = marketingFlags();
  const connection = metaPilot('connection').pilot;
  const publication = metaPilot('publication');
  const publisher = publication.pilot?.scopeId === ctx.scopeId && publication.pilot.publishers.includes(ctx.actorId);
  const accountManager = connection?.scopeId === ctx.scopeId && connection.accountManagers.includes(ctx.actorId);
  return { socialRequested: flags.requested.social, dryRun: flags.dryRun,
    liveAvailable: publisher, liveState: publication.state,
    canConnectMeta: accountManager, apiVersion: graphVersion,
    configured: { app: !!(c.appId && c.appSecret), redirect: !!c.redirectUri, encryption: !!c.keys, webhook: !!c.verifyToken },
    queue: 'UNAVAILABLE' as const, scheduling: 'UNAVAILABLE' as const };
}

// While dry run is on, only the synthetic provider can answer. No request can choose between the two.
function connector(ctx: Context, meta: SocialProvider): SocialProvider {
  const flags = marketingFlags();
  if (!flags.requested.social) throw failure('SOCIAL_DISABLED');
  if (!socialConfig().keys) throw failure('NOT_CONFIGURED', 'Credential encryption is not configured');
  if (flags.dryRun) return new MockSocialProvider();
  if (!ctx.permissions.includes('MARKETING_MANAGE_ACCOUNTS') || socialBlockers().length) throw failure('LIVE_DISABLED');
  return meta;
}

// Used only at the social HTTP boundary. Live account management never grants publishing or generic permissions.
type MetaConnection = Context & { metaPilot?: MetaPilot };
export function metaConnectionContext(ctx: Context): MetaConnection {
  if (marketingFlags().dryRun) return ctx;
  const { pilot } = metaPilot('connection');
  if (!pilot || pilot.scopeId !== ctx.scopeId || !pilot.accountManagers.includes(ctx.actorId))
    throw failure('LIVE_DISABLED');
  return { ...ctx, metaPilot: pilot, permissions: [...ctx.permissions, 'MARKETING_MANAGE_ACCOUNTS'] };
}

export async function startConnection(ctx: Context, input: unknown, meta: SocialProvider = new MetaProvider()) {
  validateFields(z.object({}).strict(), input);
  const provider = connector(ctx, meta);
  const redirectUri = provider.name === 'MOCK' ? callbackPath : socialConfig().redirectUri!;
  const state = randomBytes(32).toString('base64url');
  // Answers of abandoned attempts contain credentials, so they do not stay.
  await ctx.tx.marketingOAuthAttempt.updateMany({ where: { scopeId: ctx.scopeId, expiresAt: { lte: new Date() }, ciphertext: { not: null } },
    data: { keyId: null, nonce: null, authTag: null, ciphertext: null } });
  const now = new Date();
  const attempt = await ctx.tx.marketingOAuthAttempt.create({ data: { scopeId: ctx.scopeId, userId: ctx.actorId, provider: provider.name, stateHash: hash(state),
    redirectUri, createdAt: now, expiresAt: new Date(now.getTime() + lifetime) } });
  await recordSocial(ctx, 'MarketingScope', ctx.scopeId, 'SOCIAL_CONNECTION_STARTED');
  return { provider: provider.name, authorizationUrl: provider.authorizationUrl(state, redirectUri), expiresAt: attempt.expiresAt };
}

const callback = z.object({ state: z.string().regex(/^[\w-]{43}$/), code: z.string().min(1).max(2000).regex(/^[\x21-\x7e]+$/).optional(),
  error: z.string().max(200).optional() }).strict().refine(v => !v.code !== !v.error);
const attemptOwner = (a: { id: string; scopeId: string; userId: string }) => ['attempt', a.id, a.scopeId, a.userId];

// The attempt is used up before the provider is asked. A repeated, late or foreign callback finds nothing.
export async function finishSignIn(run: Run, input: unknown, meta: SocialProvider = new MetaProvider()) {
  const v = validateFields(callback, input);
  const { attempt, provider } = await run(async ctx => {
    const found = connector(ctx, meta);
    const where = { stateHash: hash(v.state), userId: ctx.actorId, scopeId: ctx.scopeId, provider: found.name };
    const now = new Date();
    const { count } = await ctx.tx.marketingOAuthAttempt.updateMany({ where: { ...where, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
    if (count !== 1) throw failure('CONNECTION_INVALID');
    return { provider: found, attempt: await ctx.tx.marketingOAuthAttempt.findUniqueOrThrow({ where: { stateHash: where.stateHash } }) };
  });
  if (!v.code) throw failure('CONNECTION_DENIED');
  let grant: Grant;
  try { grant = await provider.authorize(v.code, attempt.redirectUri, attempt.scopeId); } catch (error) {
    // The provider's text stays out of the answer and the log.
    throw failure(error instanceof GraphFailure && error.problem === 'INVALID_AUTHORIZATION' ? 'CONNECTION_DENIED' : 'PROVIDER_FAILED');
  }
  if (grant.accounts.some(a => a.id.startsWith('mock_') !== (provider.name === 'MOCK'))) throw failure('PROVIDER_FAILED');
  await run((ctx: MetaConnection) => {
    const { metaPilot: pilot } = ctx;
    if (provider.name === 'META' && pilot) {
      grant.accounts = grant.accounts.filter(account => allowedDestination(pilot, account.platform, account.id));
    }
    const sealed = seal(JSON.stringify(grant), attemptOwner(attempt));
    return ctx.tx.marketingOAuthAttempt.update({ where: { id: attempt.id, scopeId: ctx.scopeId, userId: ctx.actorId }, data: sealed });
  });
  return { attemptId: attempt.id, provider: provider.name, expiresAt: attempt.expiresAt,
    accounts: grant.accounts.map(({ platform, id, name, accountType, missing }) => ({ platform, providerAccountId: id, name, accountType, missing })) };
}

const choice = z.object({ attemptId: uuid, accounts: boundedArray(z.object({ platform: z.enum(['FACEBOOK','INSTAGRAM']), providerAccountId: z.string().max(200) }).strict(), 20, 1) }).strict();
// Only accounts from the provider's own answer can be chosen. The browser never supplies a credential.
export async function connectAccounts(ctx: MetaConnection, input: unknown, meta: SocialProvider = new MetaProvider()) {
  const v = validateFields(choice, input);
  const provider = connector(ctx, meta);
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingOAuthAttempt" WHERE id = ${v.attemptId} FOR UPDATE`;
  const attempt = await ctx.tx.marketingOAuthAttempt.findFirst({ where: { id: v.attemptId, scopeId: ctx.scopeId, userId: ctx.actorId, provider: provider.name,
    consumedAt: { not: null }, completedAt: null, expiresAt: { gt: new Date() } } });
  const { keyId, nonce, authTag, ciphertext } = attempt ?? {};
  if (!attempt || !keyId || !nonce || !authTag || !ciphertext) throw failure('CONNECTION_INVALID');
  const grant = JSON.parse(unseal({ keyId, nonce, authTag, ciphertext }, attemptOwner(attempt))) as Grant;
  const items = [];
  for (const wanted of v.accounts) {
    const found = grant.accounts.find(a => a.platform === wanted.platform && a.id === wanted.providerAccountId);
    if (!found) throw failure('NOT_FOUND');
    if (found.missing.length) throw failure('ACCOUNT_UNAVAILABLE');
    const pilot = ctx.metaPilot;
    if (provider.name === 'META' && pilot && !allowedDestination(pilot, found.platform, found.id)) throw failure('PILOT_DESTINATION_DENIED');
    const { platform, id: providerAccountId } = found;
    // One owner at a time. The unique index enforces the same for simultaneous requests.
    if (await ctx.tx.marketingSocialAccount.count({ where: { platform, providerAccountId, status: 'CONNECTED', scopeId: { not: ctx.scopeId } } })) throw failure('ACCOUNT_IN_USE');
    const now = new Date();
    const data = { displayName: found.name, accountType: found.accountType, isSynthetic: provider.name === 'MOCK', status: 'CONNECTED' as const, permissions: grant.permissions,
      tokenExpiresAt: grant.expiresAt && new Date(grant.expiresAt), connectedBy: ctx.actorId, connectedAt: now, disconnectedAt: null, disconnectReason: null };
    const row = await ctx.tx.marketingSocialAccount.upsert({ where: { scopeId_platform_providerAccountId: { scopeId: ctx.scopeId, platform, providerAccountId } },
      create: { ...data, scopeId: ctx.scopeId, platform, providerAccountId }, update: data });
    await storeCredential(ctx.tx, row, found.token, grant.userId);
    await recordSocial(ctx, 'MarketingSocialAccount', row.id, provider.name === 'MOCK' ? 'SOCIAL_MOCK_ACCOUNT_CONNECTED' : 'SOCIAL_ACCOUNT_CONNECTED');
    items.push(presentAccount(await ctx.tx.marketingSocialAccount.findUniqueOrThrow({ where: { id: row.id }, include: withCredential })));
  }
  await ctx.tx.marketingOAuthAttempt.update({ where: { id: attempt.id }, data: { completedAt: new Date(), keyId: null, nonce: null, authTag: null, ciphertext: null } });
  return { items };
}

type Owner = { id: string; scopeId: string; platform: MarketingSocialAccount['platform']; providerAccountId: string };
const credentialOwner = (id: string, a: Owner) => ['credential', id, a.scopeId, a.id, a.platform, a.providerAccountId];
async function storeCredential(tx: Prisma.TransactionClient, account: Owner, token: string, providerUserId: string) {
  const id = randomUUID();
  await tx.marketingSocialCredential.deleteMany({ where: { socialAccountId: account.id } });
  await tx.marketingSocialCredential.create({ data: { ...seal(token, credentialOwner(id, account)), id, scopeId: account.scopeId, socialAccountId: account.id,
    platform: account.platform, providerUserId } });
  await tx.marketingSocialAccount.update({ where: { id: account.id }, data: { credentialRef: refPrefix + id } });
}
export async function readCredential(ctx: Context, account: Owner) {
  const row = await ctx.tx.marketingSocialCredential.findFirst({ where: { scopeId: ctx.scopeId, socialAccountId: account.id } });
  if (!row) throw failure('CREDENTIAL_UNAVAILABLE');
  return unseal(row, credentialOwner(row.id, account));
}
// Key rotation: list the new key first, keep the old one, run this, then remove the old key when nothing remains.
// It is a maintenance step for an operator and has no address in the API.
export async function rotateCredentials() {
  const [active] = socialConfig().keys?.keys() ?? [];
  if (!active) throw failure('NOT_CONFIGURED', 'Credential encryption is not configured');
  const old = await serializable(tx => tx.marketingSocialCredential.findMany({ where: { keyId: { not: active } }, select: { id: true } }));
  let renewed = 0;
  for (const { id } of old) renewed += await serializable(async tx => {
    const row = await tx.marketingSocialCredential.findUnique({ where: { id }, include: { socialAccount: true } });
    if (!row || row.keyId === active) return 0;
    const parts = credentialOwner(id, row.socialAccount);
    await tx.marketingSocialCredential.update({ where: { id }, data: seal(unseal(row, parts), parts) });
    return 1;
  });
  return { renewed, remaining: await serializable(tx => tx.marketingSocialCredential.count({ where: { keyId: { not: active } } })) };
}

export async function lockAccount(ctx: Context, id: string) {
  await ctx.tx.$queryRaw`SELECT id FROM "MarketingSocialAccount" WHERE "scopeId" = ${ctx.scopeId} AND id = ${id} FOR UPDATE`;
  const row = await ctx.tx.marketingSocialAccount.findFirst({ where: { scopeId: ctx.scopeId, id }, include: withCredential });
  if (!row) throw failure('NOT_FOUND');
  return row;
}
// Removes the credential. Posts, approvals and results stay. The person's own grant ends in the provider's settings,
// because ending it from here would also cut off the other accounts of the same person.
export async function disconnectAccount(ctx: Context, id: string, input: unknown) {
  const { reason } = validateFields(z.object({ reason: text(500) }).strict(), input);
  const row = await lockAccount(ctx, id);
  if (row.status === 'DISCONNECTED') throw failure('INVALID_TRANSITION');
  await closeAccount(ctx.tx, row, 'DISCONNECTED', reason);
  await recordSocial(ctx, 'MarketingSocialAccount', id, 'SOCIAL_ACCOUNT_DISCONNECTED');
  return presentAccount(await ctx.tx.marketingSocialAccount.findUniqueOrThrow({ where: { id }, include: withCredential }));
}
export async function closeAccount(tx: Prisma.TransactionClient, row: MarketingSocialAccount, status: 'DISCONNECTED' | 'REVOKED', reason: string) {
  const now = nextTime(row);
  await tx.marketingSocialCredential.deleteMany({ where: { socialAccountId: row.id } });
  await tx.marketingSocialAccount.update({ where: { id: row.id }, data: { status, credentialRef: null, disconnectedAt: now, disconnectReason: reason, updatedAt: now } });
  await tx.marketingDelivery.updateMany({ where: { socialAccountId: row.id, OR: [{ status: { in: ['PENDING','QUEUED'] } }, { status: 'PROCESSING', completedAt: null, publishStartedAt: null }] },
    data: { status: 'CANCELLED', errorCode: 'ACCOUNT_DISCONNECTED', completedAt: now } });
}

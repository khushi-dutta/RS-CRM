import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { z } from 'zod';
import { socialConfig } from '../config/social';
import { failure } from '../utils/errors';
import { recordSocial } from './audit';
import { serializable } from './serializable';
import { closeAccount } from './social-accounts';

const maxBytes = 256 * 1024;
const same = (a: string, b: string) => { const h = (v: string) => createHash('sha256').update(v).digest(); return timingSafeEqual(h(a), h(b)); };

// The provider's confirmation of the address. Only the configured token gets the challenge back.
export function challenge(query: Record<string, unknown>) {
  const { verifyToken } = socialConfig();
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': value } = query;
  if (!verifyToken || mode !== 'subscribe' || typeof token !== 'string' || !same(token, verifyToken) || typeof value !== 'string' || !/^\w{1,200}$/.test(value)) throw failure('INVALID_SIGNATURE');
  return value;
}

const shape = z.object({ object: z.string().max(50), entry: z.array(z.object({ id: z.string().max(100).optional(), uid: z.string().max(100).optional(), time: z.number().int().positive(),
  changes: z.array(z.object({ field: z.string().max(100), value: z.unknown() })).max(100).optional() })).max(1000) });
const removal = z.object({ verb: z.literal('disconnected') });

// The documented "permissions" notice says that a person removed the app. It can only end a connection, never create or
// extend one. There is no documented notice about publishing, so a post never changes its state here.
export async function receiveNotice(signature: string | undefined, raw: unknown) {
  const { appSecret } = socialConfig();
  if (!appSecret || !signature || !Buffer.isBuffer(raw)) throw failure('INVALID_SIGNATURE');
  if (raw.length > maxBytes) throw failure('PAYLOAD_TOO_LARGE');
  if (!same(signature, 'sha256=' + createHmac('sha256', appSecret).update(raw).digest('hex'))) throw failure('INVALID_SIGNATURE');
  let body;
  try { body = shape.parse(JSON.parse(raw.toString('utf8'))); } catch { throw failure('INVALID_REQUEST'); }
  let ended = 0;
  if (body.object === 'permissions') for (const entry of body.entry) {
    const userId = entry.uid ?? entry.id;
    if (!userId || entry.time * 1000 > Date.now() + 600000 || !entry.changes?.some(c => c.field === 'connected' && removal.safeParse(c.value).success)) continue;
    ended += await serializable(async tx => {
      // A repeated or late notice does not touch a newer connection. The time has whole seconds, so the same second still counts.
      const rows = await tx.marketingSocialAccount.findMany({ where: { isSynthetic: false, credentialRecord: { providerUserId: userId },
        OR: [{ connectedAt: null }, { connectedAt: { lt: new Date((entry.time + 1) * 1000) } }] } });
      for (const row of rows) {
        await closeAccount(tx, row, 'REVOKED', 'PROVIDER_REVOKED');
        await recordSocial({ tx, scopeId: row.scopeId, actorId: null }, 'MarketingSocialAccount', row.id, 'SOCIAL_ACCOUNT_REVOKED');
      }
      return rows.length;
    });
  }
  return { ended };
}

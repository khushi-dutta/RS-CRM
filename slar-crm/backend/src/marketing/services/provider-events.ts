import { createHash, createPublicKey, randomUUID, verify } from 'crypto';
import { MarketingDeliveryStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { emailConfig } from '../config/email';
import { email } from '../validation/common';
import { failure } from '../utils/errors';
import { recordOptOut } from './consent-records';
import { recordSystem } from './audit';
import { serializable } from './serializable';

export const provider = 'SENDGRID';
const maxBytes = 2 * 1024 * 1024;
const maxEvents = 5000;
export const liveKeyPrefix = (account: string) => provider + ':' + account + ':';

// SendGrid signs the timestamp header followed by the exact request bytes with ECDSA and SHA-256.
export function verifySignature(publicKey: string, signature: string, timestamp: string, body: Buffer) {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ec' &&
      verify('sha256', Buffer.concat([Buffer.from(timestamp, 'utf8'), body]), key, Buffer.from(signature, 'base64'));
  } catch { return false; }
}

const shape = z.object({
  event: z.string().max(40), email, timestamp: z.number().int().positive(), sg_event_id: z.string().min(1).max(1000),
  delivery_id: z.string().uuid(), type: z.string().max(40).optional(), reason: z.string().max(5000).optional(),
});
type Event = z.infer<typeof shape>;
type Kind = 'PROCESSED'|'DEFERRED'|'DELIVERED'|'BOUNCED'|'BLOCKED'|'DROPPED'|'SPAM_REPORT'|'UNSUBSCRIBED';
type Reason = 'HARD_BOUNCE'|'SPAM_COMPLAINT'|'UNSUBSCRIBED'|'INVALID_ADDRESS';
const kinds: Record<string, Kind> = { processed: 'PROCESSED', deferred: 'DEFERRED', delivered: 'DELIVERED', bounce: 'BOUNCED',
  dropped: 'DROPPED', spamreport: 'SPAM_REPORT', 'spam report': 'SPAM_REPORT', unsubscribe: 'UNSUBSCRIBED', group_unsubscribe: 'UNSUBSCRIBED' };
// A blocked message is a temporary refusal by the receiving server.
const kindOf = (e: Event): Kind | undefined => e.event === 'bounce' && e.type === 'blocked' ? 'BLOCKED' :
  Object.prototype.hasOwnProperty.call(kinds, e.event) ? kinds[e.event] : undefined;
function reasonOf(kind: Kind, e: Event): Reason | null {
  if (kind === 'BOUNCED') return 'HARD_BOUNCE';
  if (kind === 'SPAM_REPORT') return 'SPAM_COMPLAINT';
  if (kind === 'UNSUBSCRIBED') return 'UNSUBSCRIBED';
  // The provider drops a message to an address on one of its own lists.
  if (kind === 'DROPPED') return /bounced address/i.test(e.reason ?? '') ? 'HARD_BOUNCE' : /spam reporting address/i.test(e.reason ?? '') ?
    'SPAM_COMPLAINT' : /unsubscribed address/i.test(e.reason ?? '') ? 'UNSUBSCRIBED' : /^invalid/i.test(e.reason ?? '') ? 'INVALID_ADDRESS' : null;
  return null;
}

// The state follows from every stored event, so the order of arrival does not matter.
async function reconcile(tx: Prisma.TransactionClient, delivery: { id: string; scopeId: string; status: MarketingDeliveryStatus; lastAttemptAt: Date | null }) {
  const rows = await tx.marketingProviderEvent.findMany({ where: { scopeId: delivery.scopeId, deliveryId: delivery.id,
    type: { in: ['DELIVERED','BOUNCED','BLOCKED','DROPPED'] } }, select: { type: true, occurredAt: true } });
  // Event times have whole seconds. When two are equal, the failure wins.
  rows.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || Number(a.type === 'DELIVERED') - Number(b.type === 'DELIVERED'));
  const [last] = rows;
  const status: MarketingDeliveryStatus = !last ? 'PROVIDER_ACCEPTED' : last.type === 'DELIVERED' ? 'DELIVERED' : 'FAILED';
  const completedAt = !last ? null : delivery.lastAttemptAt && delivery.lastAttemptAt > last.occurredAt ? delivery.lastAttemptAt : last.occurredAt;
  await tx.marketingDelivery.update({ where: { id: delivery.id }, data: { status, completedAt,
    errorCode: status === 'FAILED' ? last.type : null, failureReason: null } });
  return status !== delivery.status && status === 'FAILED';
}

async function apply(account: string, e: Event, kind: Kind) {
  return serializable(async tx => {
    await tx.$queryRaw`SELECT id FROM "MarketingDelivery" WHERE id = ${e.delivery_id} FOR UPDATE`;
    const delivery = await tx.marketingDelivery.findUnique({ where: { id: e.delivery_id }, include: { recipient: { select: { email: true } } } });
    // The event must belong to a live message that was sent through this very account to this address.
    if (!delivery || delivery.mode !== 'LIVE' || delivery.channel !== 'EMAIL' || !delivery.executionKey.startsWith(liveKeyPrefix(account)) ||
        !delivery.attemptCount || delivery.recipient?.email !== e.email) return 'ignored' as const;
    const occurredAt = new Date(e.timestamp * 1000);
    const id = randomUUID();
    const { count } = await tx.marketingProviderEvent.createMany({ skipDuplicates: true, data: [{ id, provider, accountKey: account,
      eventKey: createHash('sha256').update(e.sg_event_id).digest('hex'), scopeId: delivery.scopeId, deliveryId: delivery.id, type: kind, occurredAt }] });
    if (!count) return 'duplicate' as const;
    if (await reconcile(tx, delivery)) await recordSystem(tx, delivery.scopeId, 'MarketingDelivery', delivery.id, 'EMAIL_DELIVERY_FAILED');
    const reason = reasonOf(kind, e);
    if (reason) {
      const key = { provider, accountKey: account, email: e.email };
      const current = await tx.marketingProviderSuppression.findUnique({ where: { provider_accountKey_email: key } });
      if (!current) await tx.marketingProviderSuppression.create({ data: { ...key, reason, occurredAt, sourceEventId: id } });
      else if (occurredAt > current.occurredAt) await tx.marketingProviderSuppression.update({ where: { id: current.id },
        data: { reason, occurredAt, sourceEventId: id } });
      // Only the owner of this message gets a consent change. Other owners are protected by the row above.
      await recordOptOut(tx, delivery.scopeId, e.email, { operation: reason === 'UNSUBSCRIBED' ? 'UNSUBSCRIBE' : 'SUPPRESS',
        source: 'PROVIDER_EVENT', evidence: reason, verification: 'PROVIDER_EVENT', at: occurredAt });
    }
    await recordSystem(tx, delivery.scopeId, 'MarketingDelivery', delivery.id, 'EMAIL_EVENT_PROCESSED');
    return 'applied' as const;
  });
}

export async function receiveEvents(account: string, headers: { signature?: string; timestamp?: string }, raw: unknown) {
  const key = emailConfig().webhookKeys.get(account);
  const { signature, timestamp } = headers;
  // An unknown account and a wrong signature are answered alike.
  if (!key || !signature || !timestamp || !/^\d{1,12}$/.test(timestamp) || !Buffer.isBuffer(raw)) throw failure('INVALID_SIGNATURE');
  if (raw.length > maxBytes) throw failure('PAYLOAD_TOO_LARGE');
  if (!verifySignature(key, signature, timestamp, raw)) throw failure('INVALID_SIGNATURE');
  let body: unknown;
  try { body = JSON.parse(raw.toString('utf8')); } catch { throw failure('INVALID_REQUEST'); }
  if (!Array.isArray(body) || body.length > maxEvents) throw failure('INVALID_REQUEST');
  const result = { applied: 0, duplicate: 0, ignored: 0 };
  for (const item of body) {
    const parsed = shape.safeParse(item);
    const kind = parsed.success ? kindOf(parsed.data) : undefined;
    // An event from the future could otherwise outrank every later one. Events of other mail on the account are skipped.
    if (!parsed.success || !kind || parsed.data.timestamp * 1000 > Date.now() + 600000) { result.ignored++; continue; }
    // A failure here answers 500. The provider repeats the batch, and the events already stored are recognized.
    result[await apply(account, parsed.data, kind)]++;
  }
  return result;
}

import { createHmac, timingSafeEqual } from 'crypto';
import { emailConfig } from '../config/email';
import { failure } from '../utils/errors';
import { recordOptOut } from './consent-records';
import { serializable } from './serializable';

type Subject = { id: string; scopeId: string; email: string };
const mac = (secret: string, r: Subject) => createHmac('sha256', secret)
  .update(JSON.stringify(['marketing-unsubscribe-v1', r.id, r.scopeId, r.email])).digest();

// A random recipient identifier and a signature over it, its owner and its address. The address is not in the token,
// and nothing but an opt-out accepts the token. It does not expire, so links in old messages keep working.
export function unsubscribeToken(recipient: Subject) {
  const { unsubscribeSecret } = emailConfig();
  if (!unsubscribeSecret) return null;
  return Buffer.concat([Buffer.from(recipient.id.replace(/-/g, ''), 'hex'), mac(unsubscribeSecret, recipient)]).toString('base64url');
}

// Works without a session and whatever the marketing switches say, because earlier messages contain these links.
export async function unsubscribe(token: unknown) {
  const { unsubscribeSecret, previousSecrets } = emailConfig();
  const secrets = [unsubscribeSecret, ...previousSecrets].filter((v): v is string => !!v);
  if (!secrets.length) throw failure('NOT_CONFIGURED');
  if (typeof token !== 'string' || !/^[\w-]{64}$/.test(token)) throw failure('INVALID_TOKEN');
  const bytes = Buffer.from(token, 'base64url');
  if (bytes.length !== 48 || bytes.toString('base64url') !== token) throw failure('INVALID_TOKEN');
  const id = bytes.toString('hex', 0, 16).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return serializable(async tx => {
    const found = await tx.marketingRecipient.findUnique({ where: { id }, select: { id: true, scopeId: true, email: true } });
    // Compare even when nothing was found, so both cases do the same work.
    const subject = found ?? { id, scopeId: '', email: '' };
    const valid = secrets.map(secret => timingSafeEqual(mac(secret, subject), bytes.subarray(16))).some(Boolean);
    if (!found || !valid) throw failure('INVALID_TOKEN');
    await recordOptOut(tx, found.scopeId, found.email, { operation: 'UNSUBSCRIBE', source: 'UNSUBSCRIBE_LINK',
      evidence: 'Recipient ' + found.id, verification: 'RECIPIENT_ACTION', at: new Date() });
    // The same answer for a repeated request.
    return { status: 'UNSUBSCRIBED' as const };
  });
}

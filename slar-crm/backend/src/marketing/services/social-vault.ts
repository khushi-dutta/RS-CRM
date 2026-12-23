import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { encryptionKeys } from '../config/social';
import { failure } from '../utils/errors';

export type Sealed = { keyId: string; nonce: Buffer; authTag: Buffer; ciphertext: Buffer };
// The owner is authenticated with the text. A value copied to another row, account or scope does not open.
const owner = (parts: readonly string[]) => Buffer.from(JSON.stringify(parts), 'utf8');

export function seal(plain: string, parts: readonly string[]): Sealed {
  const [active] = encryptionKeys() ?? [];
  // There is no fallback key. Without configuration nothing is stored.
  if (!active) throw failure('NOT_CONFIGURED', 'Credential encryption is not configured');
  const [keyId, key] = active;
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  cipher.setAAD(owner([keyId, ...parts]));
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return { keyId, nonce, authTag: cipher.getAuthTag(), ciphertext };
}

export function unseal(sealed: Sealed, parts: readonly string[]) {
  const key = encryptionKeys()?.get(sealed.keyId);
  if (!key) throw failure('NOT_CONFIGURED', 'Credential encryption is not configured');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.nonce, { authTagLength: 16 });
    decipher.setAAD(owner([sealed.keyId, ...parts]));
    decipher.setAuthTag(sealed.authTag);
    return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]).toString('utf8');
  } catch { throw failure('CREDENTIAL_UNAVAILABLE'); }
}

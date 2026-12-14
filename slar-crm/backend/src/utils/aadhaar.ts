import crypto from 'crypto';
import { UserRole } from '@slar-crm/shared';

const ENCRYPTION_PREFIX = 'enc:v1:';

function getAadhaarKey(): Buffer {
  const secret = process.env.AADHAAR_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('Missing AADHAAR_ENCRYPTION_KEY or JWT_SECRET for Aadhaar encryption');
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptAadhaar(plain: string | null | undefined): string | null {
  if (!plain) return null;
  const digits = String(plain).replace(/\D/g, '');
  if (!digits) return null;
  if (String(plain).startsWith(ENCRYPTION_PREFIX)) return String(plain);

  const key = getAadhaarKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(digits, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTION_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptAadhaar(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (!stored.startsWith(ENCRYPTION_PREFIX)) {
    return stored;
  }
  const parts = stored.slice(ENCRYPTION_PREFIX.length).split(':');
  if (parts.length !== 3) return null;
  try {
    const [ivHex, tagHex, cipherHex] = parts;
    const key = getAadhaarKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(cipherHex, 'hex')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function maskAadhaar(stored: string | null | undefined): string | null {
  const plain = decryptAadhaar(stored);
  if (!plain) return null;
  const digits = plain.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

export function canViewAadhaar(role: UserRole | string): boolean {
  return role === UserRole.ADMIN || role === UserRole.DOCUMENTATION;
}

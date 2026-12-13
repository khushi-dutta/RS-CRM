import bcrypt from 'bcryptjs';
import crypto from 'crypto';

// Without characters that look alike (0/O, 1/l/I), because people pass it on by phone or on paper
const CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/**
 * A first password for a new or reset account. Send `password` back once, to the person who asked for it,
 * and store only `hash`. Never log it.
 */
export async function createTemporaryPassword() {
  const password = Array.from({ length: 12 }, () => CHARACTERS[crypto.randomInt(CHARACTERS.length)]).join('');
  return { password, hash: await bcrypt.hash(password, 10) };
}

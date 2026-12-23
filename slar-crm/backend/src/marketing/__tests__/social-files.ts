import { crc32, deflateSync } from 'zlib';

// Synthetic pictures and settings for the social tests. Not a test file itself.
export function jpegFile(width: number, height: number, o: { extra?: [number, Buffer][]; tail?: Buffer; frame?: number; scans?: number } = {}) {
  const part = (marker: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
  const frame = Buffer.from([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]);
  const scan = Buffer.concat([part(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56])]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), part(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')), ...(o.extra ?? []).map(([m, b]) => part(m, b)),
    part(0xdb, Buffer.alloc(65, 1)), part(o.frame ?? 0xc0, frame), part(0xc4, Buffer.alloc(20)), ...Array(o.scans ?? 1).fill(scan), Buffer.from([0xff, 0xd9]), o.tail ?? Buffer.alloc(0)]);
}
export function chunk(type: string, body: Buffer) {
  const head = Buffer.alloc(4), tail = Buffer.alloc(4), named = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  head.writeUInt32BE(body.length); tail.writeUInt32BE((crc32 as (data: Buffer) => number)(named));
  return Buffer.concat([head, named, tail]);
}
export function pngFile(width: number, height: number, o: { extra?: Buffer; raw?: Buffer; packed?: Buffer } = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), o.extra ?? Buffer.alloc(0),
    chunk('IDAT', o.packed ?? deflateSync(o.raw ?? Buffer.alloc((1 + width * 3) * height))), chunk('IEND', Buffer.alloc(0))]);
}
// Complete live settings with unusable values. Tests always pass a mocked transport or provider.
export const liveSocial = (): Record<string, string> => ({ MARKETING_ENABLED: 'true', MARKETING_SOCIAL_ENABLED: 'true', MARKETING_DRY_RUN: 'false', MARKETING_META_APP_ID: '1234567890',
  MARKETING_META_APP_SECRET: '0'.repeat(32), MARKETING_META_REDIRECT_URI: 'https://app.example.invalid/marketing/social-posts/callback',
  MARKETING_META_WEBHOOK_VERIFY_TOKEN: 'synthetic-verify-token-'.repeat(2), MARKETING_SOCIAL_ENCRYPTION_KEYS: 'test:' + Buffer.alloc(32, 7).toString('base64') });

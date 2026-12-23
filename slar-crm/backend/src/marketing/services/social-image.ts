import { promisify } from 'util';
import { inflate } from 'zlib';
import { failure } from '../utils/errors';

// Reads and rebuilds images without an image library. The structure is checked, only the parts needed for display are
// kept, and camera data such as the location is dropped. JPEG pixels are not decoded, so damaged picture data can pass.
export const maxImageBytes = 8 * 1024 * 1024;
const maxPixels = 40_000_000;
const maxPngPixels = 16_000_000;
const maxSide = 10_000;
export type Image = { mimeType: 'image/jpeg' | 'image/png'; width: number; height: number; data: Buffer };
const reject = (code: string) => failure('INVALID_REQUEST', 'image: ' + code);
const unpack = promisify(inflate) as (data: Buffer, options: { maxOutputLength: number }) => Promise<Buffer>;

function size(width: number, height: number, limit: number) {
  if (!width || !height) throw reject('MALFORMED');
  if (width > maxSide || height > maxSide || width * height > limit) throw reject('TOO_MANY_PIXELS');
}

// The orientation is the only camera value that changes how the picture looks.
function orientation(segment: Buffer) {
  if (segment.toString('latin1', 0, 6) !== 'Exif\0\0') return 0;
  const tiff = segment.subarray(6);
  const little = tiff.toString('latin1', 0, 2) === 'II';
  try {
    const u16 = (at: number) => little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
    const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let i = 0, count = Math.min(u16(start), 200); i < count; i++) {
      const at = start + 2 + i * 12;
      if (u16(at) === 0x0112) { const value = u16(at + 8); return value >= 2 && value <= 8 ? value : 0; }
    }
  } catch { /* Damaged camera data is dropped with the rest. */ }
  return 0;
}
const orientationSegment = (value: number) => Buffer.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8,
  0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0]);

function jpeg(source: Buffer): Image {
  const kept: Buffer[] = [];
  let at = 2, width = 0, height = 0, scans = 0, turn = 0;
  for (;;) {
    if (source[at] !== 0xff) throw reject('MALFORMED');
    while (source[at + 1] === 0xff) at++;
    const marker = source[at + 1];
    if (marker === 0xd9) {
      if (!scans) throw reject('MALFORMED');
      // Anything behind the end marker is dropped, including hidden files and further pictures.
      const head = Buffer.concat([Buffer.from([0xff, 0xd8]), turn ? orientationSegment(turn) : Buffer.alloc(0)]);
      const sideways = turn >= 5;
      return { mimeType: 'image/jpeg', width: sideways ? height : width, height: sideways ? width : height,
        data: Buffer.concat([head, ...kept, Buffer.from([0xff, 0xd9])]) };
    }
    if (marker === undefined || at + 4 > source.length) throw reject('MALFORMED');
    const length = source.readUInt16BE(at + 2);
    const end = at + 2 + length;
    if (length < 2 || end > source.length) throw reject('MALFORMED');
    const body = source.subarray(at + 4, end);
    let keep = [0xdb, 0xc4, 0xdd].includes(marker);
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (width || body.length < 6 || body.length !== 6 + body[5] * 3) throw reject('MALFORMED');
      if (body[0] !== 8 || ![1, 3].includes(body[5])) throw reject('UNSUPPORTED');
      height = body.readUInt16BE(1); width = body.readUInt16BE(3);
      size(width, height, maxPixels);
      keep = true;
    } else if (marker === 0xe1) turn ||= orientation(body);
    // Colour profile, JFIF and Adobe segments change the colours.
    else if (marker === 0xe0 || marker === 0xee || marker === 0xe2 && body.toString('latin1', 0, 12) === 'ICC_PROFILE\0') keep = true;
    else if (marker === 0xda) {
      // Many progressive passes are a known way to make a small file expensive to open.
      if (!width || ++scans > 50) throw reject('MALFORMED');
      let next = end;
      while (next < source.length - 1 && !(source[next] === 0xff && source[next + 1] !== 0 && !(source[next + 1] >= 0xd0 && source[next + 1] <= 0xd7))) next++;
      if (next >= source.length - 1 || next === end) throw reject('MALFORMED');
      kept.push(source.subarray(at, next));
      at = next;
      continue;
    } else if (!keep && !(marker >= 0xe3 && marker <= 0xef) && marker !== 0xe2 && marker !== 0xfe) throw reject('UNSUPPORTED');
    if (keep) kept.push(source.subarray(at, end));
    at = end;
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
const crc32 = (data: Buffer) => { let c = 0xffffffff; for (const byte of data) c = crcTable[(c ^ byte) & 255] ^ c >>> 8; return ~c >>> 0; };
const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
async function png(source: Buffer): Promise<Image> {
  const kept: Buffer[] = [signature], pixels: Buffer[] = [];
  let at = 8, header: Buffer | null = null, palette = false, ended = false;
  while (!ended) {
    if (at + 12 > source.length) throw reject('MALFORMED');
    const length = source.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > source.length) throw reject('MALFORMED');
    const type = source.toString('latin1', at + 4, at + 8);
    if (crc32(source.subarray(at + 4, end - 4)) !== source.readUInt32BE(end - 4)) throw reject('MALFORMED');
    const body = source.subarray(at + 8, end - 4);
    if (!header !== (type === 'IHDR')) throw reject('MALFORMED');
    if (type === 'IHDR') {
      if (length !== 13) throw reject('MALFORMED');
      header = body;
    } else if (type === 'acTL') throw reject('UNSUPPORTED');
    else if (type === 'PLTE') palette = true;
    else if (type === 'IDAT') pixels.push(body);
    else if (type === 'IEND') ended = true;
    // An upper-case first letter marks a part that readers must understand.
    else if (/^[A-Z]/.test(type)) throw reject('UNSUPPORTED');
    if (['IHDR','PLTE','IDAT','IEND','tRNS','sRGB','gAMA','cHRM'].includes(type)) kept.push(source.subarray(at, end));
    at = end;
  }
  const [depth, color, compression, filter, interlace] = header!.subarray(8);
  const [width, height] = [header!.readUInt32BE(0), header!.readUInt32BE(4)];
  size(width, height, maxPngPixels);
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[color];
  if (!channels || compression || filter || interlace || !(depth === 8 || [1, 2, 4].includes(depth) && (color === 0 || color === 3))) throw reject('UNSUPPORTED');
  if (color === 3 && !palette) throw reject('MALFORMED');
  // The exact size is known from the header, so a file that unpacks to more is stopped there.
  const row = 1 + Math.ceil(width * channels * depth / 8);
  const raw = await unpack(Buffer.concat(pixels), { maxOutputLength: row * height + 1 }).catch(() => { throw reject('MALFORMED'); });
  if (raw.length !== row * height) throw reject('MALFORMED');
  for (let i = 0; i < raw.length; i += row) if (raw[i] > 4) throw reject('MALFORMED');
  return { mimeType: 'image/png', width, height, data: Buffer.concat(kept) };
}

export async function readImage(source: Buffer, declared: string): Promise<Image> {
  if (source.length > maxImageBytes) throw failure('PAYLOAD_TOO_LARGE');
  const kind = source.length > 3 && source[0] === 0xff && source[1] === 0xd8 && source[2] === 0xff ? 'image/jpeg' :
    source.subarray(0, 8).equals(signature) ? 'image/png' : null;
  // The content decides. A name or declared type alone never makes a file an image.
  if (!kind) throw reject('UNSUPPORTED');
  if ((declared === 'image/jpg' ? 'image/jpeg' : declared) !== kind) throw reject('TYPE_MISMATCH');
  return kind === 'image/jpeg' ? jpeg(source) : png(source);
}

export type Shape = { mimeType: string; sizeBytes: number | bigint; width: number | null; height: number | null };
// Published limits of the two platforms for single pictures. Meta scales wide pictures down itself.
export function imageProblems(image: Shape, platform: 'FACEBOOK' | 'INSTAGRAM') {
  const problems: string[] = [];
  const { width, height } = image;
  if (!width || !height || !['image/jpeg','image/png'].includes(image.mimeType)) return ['UNSUPPORTED'];
  if (image.sizeBytes > maxImageBytes) problems.push('TOO_LARGE');
  if (platform === 'INSTAGRAM') {
    if (image.mimeType !== 'image/jpeg') problems.push('JPEG_ONLY');
    if (width < 320) problems.push('TOO_NARROW');
    if (width / height < 0.8 || width / height > 1.91) problems.push('ASPECT_RATIO');
  }
  return problems;
}

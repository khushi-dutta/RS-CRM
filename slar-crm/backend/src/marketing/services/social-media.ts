import { createHash } from 'crypto';
import { MarketingMedia } from '@prisma/client';
import { z } from 'zod';
import { signedFileUrl, uploadBufferToS3 } from '../../utils/s3';
import { failure } from '../utils/errors';
import { pageNumber, scopeKey, text, validateFields } from '../validation/common';
import { Context } from './access';
import { recordSocial } from './audit';
import type { Run } from './emails';
import { imageProblems, maxImageBytes, readImage } from './social-image';

export const mediaQuery = z.object({ scopeId: scopeKey, page: pageNumber }).strict();
const details = z.object({ altText: z.string().trim().transform(v => v || null).pipe(text(1000).nullable()).prefault('') }).strict();
const folder = 'marketing-media/';

export const presentMedia = (row: MarketingMedia) => ({ id: row.id, filename: row.originalFilename, mimeType: row.mimeType, sizeBytes: Number(row.sizeBytes),
  width: row.width, height: row.height, altText: row.altText, createdAt: row.createdAt,
  problems: { FACEBOOK: imageProblems(row, 'FACEBOOK'), INSTAGRAM: imageProblems(row, 'INSTAGRAM') } });

export async function listMedia(ctx: Context, q: z.output<typeof mediaQuery>) {
  const where = { scopeId: ctx.scopeId, objectKey: { startsWith: folder } };
  const total = await ctx.tx.marketingMedia.count({ where });
  const rows = await ctx.tx.marketingMedia.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (q.page - 1) * 20, take: 20 });
  return { total, page: q.page, items: rows.map(presentMedia) };
}
// The folder check keeps customer documents out, even if a row ever named one.
export async function getMedia(ctx: Context, id: string) {
  const row = await ctx.tx.marketingMedia.findFirst({ where: { scopeId: ctx.scopeId, id, objectKey: { startsWith: folder } } });
  if (!row) throw failure('NOT_FOUND');
  return row;
}

export async function addMedia(run: Run, file: { buffer: Buffer; mimetype: string; originalname: string } | undefined, input: unknown) {
  const { altText } = validateFields(details, input);
  if (!file) throw failure('INVALID_REQUEST', 'image: REQUIRED');
  const image = await readImage(file.buffer, file.mimetype);
  // The name follows from the content, so stored media never changes and an approval keeps its exact picture.
  const digest = createHash('sha256').update(image.data).update(altText ?? '').digest('hex');
  const filename = file.originalname.split(/[\\/]/).pop()!.replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').trim().slice(-120) || 'image';
  const key = (scopeId: string) => folder + scopeId.replace(':', '-') + '/' + digest + (image.mimeType === 'image/png' ? '.png' : '.jpg');
  const find = (ctx: Context) => ctx.tx.marketingMedia.findUnique({ where: { scopeId_objectKey: { scopeId: ctx.scopeId, objectKey: key(ctx.scopeId) } } });
  const known = await run(async ctx => ({ row: await find(ctx), objectKey: key(ctx.scopeId) }));
  if (known.row) return presentMedia(known.row);
  try { await uploadBufferToS3(image.data, known.objectKey, image.mimeType); } catch { throw failure('STORAGE_UNAVAILABLE'); }
  return run(async ctx => {
    const row = await find(ctx) ?? await ctx.tx.marketingMedia.create({ data: { scopeId: ctx.scopeId, objectKey: known.objectKey, originalFilename: filename, mimeType: image.mimeType,
      sizeBytes: image.data.length, width: image.width, height: image.height, altText, createdBy: ctx.actorId } });
    await recordSocial(ctx, 'MarketingMedia', row.id, 'SOCIAL_MEDIA_ADDED');
    return presentMedia(row);
  });
}

// The browser gets the picture from this server. The address in the storage is never handed out.
export async function mediaBytes(row: MarketingMedia) {
  try {
    const url = await signedFileUrl(row.objectKey);
    if (!url) throw new Error('Not stored');
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    const data = Buffer.from(await response.arrayBuffer());
    if (!response.ok || data.length !== Number(row.sizeBytes) || data.length > maxImageBytes) throw new Error('Unexpected answer');
    return data;
  } catch { throw failure('STORAGE_UNAVAILABLE'); }
}

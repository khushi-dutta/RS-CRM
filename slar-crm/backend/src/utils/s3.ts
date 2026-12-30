import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const REGION = process.env.AWS_REGION || 'ap-south-1';
const BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || 'slar-crm-documents';

const s3Client = new S3Client({
  region: REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'mock',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'mock',
  },
});

/**
 * Uploads a raw buffer to S3 and returns its canonical HTTPS object URL.
 */
export async function uploadBufferToS3(
  buffer: Buffer,
  keyPath: string,
  contentType: string
): Promise<string> {
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: keyPath,
      Body: buffer,
      ContentType: contentType,
    })
  );

  return `https://${BUCKET_NAME}.s3.${REGION}.amazonaws.com/${keyPath}`;
}

/**
 * Converts a Base64 string (typically from Canvas PNG) to a buffer and uploads to S3.
 */
export async function uploadBase64ToS3(base64DataUrl: string, keyPath: string): Promise<string> {
  const match = base64DataUrl.match(/^data:(image\/[-+\w]+);base64,/i);
  const contentType = match ? match[1] : 'image/png';
  const base64Data = base64DataUrl.replace(/^data:image\/[-+\w]+;base64,/i, '');
  const buffer = Buffer.from(base64Data, 'base64');

  return uploadBufferToS3(buffer, keyPath, contentType);
}

/** Sign an approved Marketing object key. This path does not accept a URL. */
export function signedMarketingImage(key: string, mime: 'image/jpeg' | 'image/png') {
  if (!/^marketing-media\/(?:company|dealer-[a-f0-9-]{36})\/[a-f0-9]{64}\.(?:jpg|png)$/.test(key))
    throw new Error('Invalid Marketing image key');
  return getSignedUrl(s3Client, new GetObjectCommand({
    Bucket: BUCKET_NAME, Key: key, ResponseContentType: mime,
  }), { expiresIn: 600 });
}

/**
 * A one-hour link to a stored file. The bucket is private, so the address saved at upload does not open by itself.
 * Returns null for files that were never stored.
 */
export async function signedFileUrl(stored: string): Promise<string | null> {
  if (stored.startsWith('local://')) return null;
  let key = stored;
  if (stored.startsWith('http')) {
    const { hostname, pathname } = new URL(stored);
    const path = decodeURIComponent(pathname.slice(1));
    if (hostname.startsWith(`${BUCKET_NAME}.`)) key = path;
    else if (hostname.endsWith('amazonaws.com') && path.startsWith(`${BUCKET_NAME}/`)) {
      key = path.slice(BUCKET_NAME.length + 1);
    } else {
      return stored;
    }
  }
  return getSignedUrl(
    s3Client,
    new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key }),
    { expiresIn: 3600 }
  );
}

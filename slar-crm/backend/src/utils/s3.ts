import AWS from 'aws-sdk';

// Configure S3 instances grabbing ENV defaults
const s3 = new AWS.S3({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'mock',
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'mock',
  region: process.env.AWS_REGION || 'ap-south-1',
});

const BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME || 'slar-crm-documents';

/**
 * Uploads a raw buffer to S3 paths.
 */
export async function uploadBufferToS3(buffer: Buffer, keyPath: string, contentType: string): Promise<string> {
  const params = {
    Bucket: BUCKET_NAME,
    Key: keyPath,
    Body: buffer,
    ContentType: contentType,
  };

  const data = await s3.upload(params).promise();
  return data.Location;
}

/**
 * Converts a Base64 string (typically from Canvas PNG) to a buffer and uploads to S3.
 */
export async function uploadBase64ToS3(base64DataUrl: string, keyPath: string): Promise<string> {
  // Strip off standard data URL preamble if it exists (e.g. data:image/png;base64,)
  const base64Data = base64DataUrl.replace(/^data:image\/\\w+;base64,/, '');
  const buffer = Buffer.from(base64Data, 'base64');
  
  return uploadBufferToS3(buffer, keyPath, 'image/png');
}

/**
 * A one-hour link to a stored file. The bucket is private, so the address saved at upload does not open by itself.
 * Returns null for files that were never stored.
 */
export function signedFileUrl(stored: string): string | null {
  if (stored.startsWith('local://')) return null;
  let key = stored;
  if (stored.startsWith('http')) {
    const { hostname, pathname } = new URL(stored);
    const path = decodeURIComponent(pathname.slice(1));
    if (hostname.startsWith(`${BUCKET_NAME}.`)) key = path;
    else if (hostname.endsWith('amazonaws.com') && path.startsWith(`${BUCKET_NAME}/`)) key = path.slice(BUCKET_NAME.length + 1);
    else return stored;
  }
  return s3.getSignedUrl('getObject', { Bucket: BUCKET_NAME, Key: key, Expires: 3600 });
}

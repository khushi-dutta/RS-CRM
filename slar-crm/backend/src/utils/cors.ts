const DEV_LOCALHOST_RE = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

export function getAllowedOrigins(): string[] {
  return process.env.FRONTEND_URL
    ? process.env.FRONTEND_URL.split(',').map((url) => url.trim()).filter(Boolean)
    : ['http://localhost:5173'];
}

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  if (getAllowedOrigins().includes(origin)) return true;
  if (process.env.NODE_ENV !== 'production' && DEV_LOCALHOST_RE.test(origin)) {
    return true;
  }
  return false;
}

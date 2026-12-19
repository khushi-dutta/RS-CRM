import { Request } from 'express';
import { prisma } from '../lib/clients';

/** The caller's address, as Express reads it behind the configured proxies. */
export function clientIp(req: Request): string | null {
  return req.ip || req.socket?.remoteAddress || null;
}

/**
 * Writes one line in the audit trail for a change to users, passwords or settings.
 * A failure here is logged and never undoes the change itself.
 */
export async function recordAudit(req: Request & { user?: { id: string } }, eventType: string, description: string, metadata: Record<string, unknown> = {}) {
  try {
    await prisma.timelineEvent.create({
      data: {
        eventType,
        description,
        performedBy: req.user?.id ?? null,
        metadata: { ...metadata, ip: clientIp(req) } as any,
      },
    });
  } catch (err: any) {
    console.error(`[audit] Could not record ${eventType}: ${err?.message}`);
  }
}

import { Prisma } from '@prisma/client';
import { JwtPayload } from '@slar-crm/shared';
import { prisma } from '../../lib/clients';
import { requireEnabled } from '../config/feature-flags';
import { failure, safeError } from '../utils/errors';
import { scopeKey, uuid, validate } from '../validation/common';

export type Permission = 'MARKETING_VIEW' | 'MARKETING_MANAGE' | 'MARKETING_VIEW_AUDIT' |
  'MARKETING_APPROVE' | 'MARKETING_MANAGE_AUDIENCE' | 'MARKETING_MANAGE_SETTINGS' |
  'MARKETING_MANAGE_ACCOUNTS' | 'MARKETING_SCHEDULE' | 'MARKETING_PUBLISH';
const grants: readonly Permission[] = ['MARKETING_VIEW', 'MARKETING_MANAGE', 'MARKETING_VIEW_AUDIT', 'MARKETING_APPROVE'];

export type Context = {
  tx: Prisma.TransactionClient;
  actorId: string;
  scopeId: string;
  dealerId: string | null;
  permissions: readonly Permission[];
};

// The identity is supplied exclusively by authenticate. Lock the actor and dealer
// while authorizing writes, and reject JWTs carrying obsolete role assignments.
export async function resolveAccess(tx: Prisma.TransactionClient, identity: JwtPayload): Promise<Context | null> {
  const [user] = await tx.$queryRaw<{ role: string; dealerId: string | null }[]>`
    SELECT role, "dealerId" FROM "User" WHERE id = ${identity.id} AND "isActive" FOR SHARE`;
  if (!user || user.role !== identity.role || user.dealerId !== identity.dealerId) return null;
  const dealerId = user.dealerId;
  if (user.role === 'DEALER_ADMIN' && dealerId) {
    const ids = (process.env.MARKETING_DEALER_IDS || '').split(',');
    if (!ids.every(id => uuid.safeParse(id).success) || !ids.includes(dealerId)) return null;
    const active = await tx.$queryRaw`SELECT id FROM "Dealer" WHERE id = ${dealerId} AND "isActive" FOR SHARE`;
    if (!Array.isArray(active) || !active.length) return null;
  } else if (user.role !== 'ADMIN' || dealerId !== null) return null;
  return { tx, actorId: identity.id, dealerId, scopeId: dealerId ? 'dealer:' + dealerId : 'company', permissions: grants };
}

export async function authorized<T>(identity: JwtPayload, permission: Permission,
  operation: (ctx: Context) => Promise<T>): Promise<T> {
  requireEnabled();
  try {
    return await prisma.$transaction(async tx => {
      const ctx = await resolveAccess(tx, identity);
      if (!ctx?.permissions.includes(permission)) throw failure('PERMISSION_DENIED');
      return operation(ctx);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    throw safeError(error);
  }
}

export async function requireScope(ctx: Context, requested: string) {
  if (validate(scopeKey, requested) !== ctx.scopeId) throw failure('SCOPE_DENIED');
  const scope = await ctx.tx.marketingScope.findFirst({
    where: { id: ctx.scopeId, dealerId: ctx.dealerId }, select: { id: true },
  });
  if (!scope) throw failure('NOT_FOUND');
  return scope.id;
}

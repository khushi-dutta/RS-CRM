import { z } from 'zod';
import { Context, requireScope } from './access';
import { boundedArray, channel, email, scopeKey, validate } from '../validation/common';
import { failure } from '../utils/errors';
import { emailConfig } from '../config/email';

const batch = z.object({ scopeId: scopeKey, channel, emails: boundedArray(email, 500, 1) }).strict();

// Always read current state. No lead, recipient snapshot or cached grant is authoritative.
export async function evaluateConsent(ctx: Context, input: z.input<typeof batch>) {
  const parsed = validate(batch, input);
  const scopeId = await requireScope(ctx, parsed.scopeId);
  const rows = await ctx.tx.marketingConsent.findMany({
    where: { scopeId, channel: parsed.channel, email: { in: [...new Set(parsed.emails)] } },
    select: { email: true, status: true, grantedAt: true, withdrawnAt: true, suppressionReason: true },
  });
  const byEmail = new Map(rows.map(row => [row.email, row]));
  // A bounce or complaint blocks the address for every owner that sends through the same provider account.
  // No consent change here can lift it.
  const { accountKey } = emailConfig();
  const blocked = new Set(parsed.channel === 'EMAIL' && accountKey ? (await ctx.tx.marketingProviderSuppression.findMany({
    where: { provider: 'SENDGRID', accountKey, email: { in: [...new Set(parsed.emails)] } }, select: { email: true } })).map(row => row.email) : []);
  const now = new Date();
  return parsed.emails.map(address => {
    const row = byEmail.get(address);
    const suppressed = blocked.has(address) || (!!row && (row.status === 'SUPPRESSED' || row.status === 'UNSUBSCRIBED' ||
      row.status === 'WITHDRAWN' || !!row.withdrawnAt || !!row.suppressionReason));
    const allowed = !!(row?.status === 'GRANTED' && row.grantedAt && row.grantedAt <= now && !suppressed);
    return { allowed, status: row?.status ?? 'MISSING', suppressed };
  });
}

export async function requireConsent(ctx: Context, scopeId: string, address: string, medium: z.infer<typeof channel>) {
  const [decision] = await evaluateConsent(ctx, { scopeId, channel: medium, emails: [address] });
  if (!decision.allowed) throw failure(decision.suppressed ? 'SUPPRESSED' : 'CONSENT_REQUIRED');
}
